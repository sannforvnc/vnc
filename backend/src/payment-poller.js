import { query } from "./db.js";
import { reconcile } from "./pay.js";

// EXPIRED invoices need a final successful check after the provider's 10-minute
// grace period. Do not forget unpaid invoices when the service is offline.
export async function pollPayments() {
  const invoices = await query(`
    update invoices set payment_poll_attempt_at = now()
    where id in (
      select id from invoices
      where (
        status in ('CREATING', 'UNKNOWN', 'PENDING')
        or (status = 'EXPIRED' and (
          payment_poll_verified_at is null or
          payment_poll_verified_at <= coalesce(expires, created + interval '15 minutes') + interval '10 minutes'
        ))
      )
      and created <= now() - interval '5 seconds'
      and (payment_poll_attempt_at is null or payment_poll_attempt_at <= now() - interval '55 seconds')
      order by payment_poll_attempt_at asc nulls first, created asc, id asc
      limit 20 for update skip locked
    ) returning id
  `);
  for (const invoice of invoices) {
    try {
      await reconcile(invoice.id, null);
      await query(
        "update invoices set payment_poll_verified_at = now() where id = $1",
        [invoice.id],
      );
    } catch (error) {
      console.error("Rekonsiliasi pembayaran tertunda:", invoice.id);
    }
  }
}

export function startPaymentPolling({ intervalMs = 60000 } = {}) {
  let stopped = false;
  let timer;
  async function tick() {
    try {
      if (process.env.GATEWAY_API_KEY) await pollPayments();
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
