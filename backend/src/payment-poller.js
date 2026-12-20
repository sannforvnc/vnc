import { legacyEnabled } from "./gateways/index.js";
import { mode } from "./gateways/fintar.js";
import { query } from "./db.js";
import { reconcile } from "./pay.js";

// EXPIRED invoices need a final successful check after the provider's 10-minute
// grace period. Do not forget unpaid invoices when the service is offline.
export async function pollPayments() {
  const invoices = await query(
    `
    update invoices set payment_poll_attempt_at = now()
    where id in (
      select id from invoices
      where ((gateway='zetapay' and $1) or (gateway='fintar' and livemode=$2))
      and (
        webhook_due is not null or status in ('CREATING','UNKNOWN','PENDING')
        or ((status='EXPIRED' or (gateway='fintar' and status='FAILED' and provider is not null))
          and (payment_poll_verified_at is null or
            (payment_poll_verified_at <= coalesce(expires,created+interval '15 minutes') + interval '10 minutes'
            and (gateway='zetapay' or now()>expires+interval '10 minutes'))))
      )
      and (webhook_due is not null or created <= now() - interval '5 seconds')
      and (payment_poll_attempt_at is null or payment_poll_attempt_at <= now() -
        case when webhook_due is null and status='PENDING' and method like 'va%' and created<now()-interval '30 minutes'
             then interval '10 minutes' else interval '55 seconds' end)
      order by (webhook_due is not null) desc,payment_poll_attempt_at asc nulls first, created asc, id asc
      limit 20 for update skip locked
    ) returning id,webhook_due
  `,
    [legacyEnabled(), mode()],
  );
  for (const invoice of invoices) {
    try {
      await reconcile(invoice.id, null);
    } catch (error) {
      if (invoice.webhook_due)
        await query(
          "update payment_webhooks set outcome='retry',checked_at=now() where event=$1 and outcome in ('queued','retry')",
          [invoice.webhook_due],
        );
      console.error(
        "Rekonsiliasi pembayaran tertunda:",
        invoice.id,
        error.code || error.name,
        error.requestId,
      );
    }
  }
}

export function startPaymentPolling({ intervalMs = 60000 } = {}) {
  let stopped = false;
  let timer;
  async function tick() {
    try {
      if (legacyEnabled() || mode() !== null) await pollPayments();
    } catch (error) {
      console.error("Pemeriksaan pembayaran gagal:", error.code || error.name);
    } finally {
      if (!stopped) timer = setTimeout(tick, intervalMs);
    }
  }
  void tick();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
