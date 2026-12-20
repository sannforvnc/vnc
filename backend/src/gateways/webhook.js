import { createHmac, timingSafeEqual } from "node:crypto";
import { check, query, tx } from "../db.js";
import { mode } from "./fintar.js";

function authentic(raw, header, secret) {
  if (!secret || !Buffer.isBuffer(raw) || !header) return false;
  const parts = header.split(/\s*,\s*/);
  const stamps = parts.filter((part) => /^t=\d{1,12}$/.test(part));
  if (
    stamps.length !== 1 ||
    Math.abs(Math.floor(Date.now() / 1000) - Number(stamps[0].slice(2))) > 300
  )
    return false;
  const mac = createHmac("sha256", secret)
    .update(stamps[0].slice(2) + ".")
    .update(raw)
    .digest();
  return parts.some(
    (part) =>
      /^v1=[0-9a-f]{64}$/i.test(part) &&
      timingSafeEqual(mac, Buffer.from(part.slice(3), "hex")),
  );
}
const relevant = ["payment.paid", "payment.expired", "payment.failed"];
const eventId = /^evt_[A-Za-z0-9_-]{1,128}$/;
export const validEventId = (id) => typeof id === "string" && eventId.test(id);

export async function webhook(req, res) {
  const live = mode();
  const secret = live
    ? process.env.FINTAR_WEBHOOK_SECRET
    : process.env.FINTAR_WEBHOOK_SECRET_TEST;
  check(live !== null && !!secret, "Webhook Fintar belum dikonfigurasi", 503);
  check(
    authentic(req.body, req.get("Fintar-Signature-V1"), secret),
    "Tanda tangan atau waktu webhook tidak valid",
    401,
  );
  let e;
  try {
    e = JSON.parse(req.body);
  } catch {
    return res.sendStatus(400);
  }
  check(
    validEventId(e?.id) &&
      e.id === req.get("Fintar-Event-Id") &&
      typeof e.type === "string" &&
      /^[a-z][a-z_.-]{0,79}$/i.test(e.type) &&
      typeof e.livemode === "boolean",
    "Webhook tidak valid",
    400,
  );
  if (e.livemode !== live) return res.sendStatus(200);
  await tx(async (q) => {
    const [invoice] =
      relevant.includes(e.type) &&
      /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(
        e.data?.external_id,
      ) &&
      /^payreq_[A-Za-z0-9_-]{1,150}$/.test(e.data?.payment_request_id)
        ? await q(
            `select id,status,webhook_due from invoices where gateway='fintar' and livemode=$1
  and id=$2 and (provider=$3 or (provider is null and status in ('CREATING','UNKNOWN'))) for update`,
            [live, e.data.external_id, e.data.payment_request_id],
          )
        : [];
    const outcome = !invoice
      ? relevant.includes(e.type)
        ? "unmatched"
        : "ignored"
      : invoice.status === "PAID"
        ? "paid"
        : "queued";
    const [fresh] = await q(
      `insert into payment_webhooks(event,invoice,event_type,livemode,outcome)
       values($1,$2,$3,$4,$5) on conflict do nothing returning event`,
      [e.id, invoice?.id, e.type, live, outcome],
    );
    if (!fresh || outcome !== "queued") return;
    // Keep a paid notification ahead of a later expired/failed signal.
    if (invoice.webhook_due && e.type !== "payment.paid") {
      const [pending] = await q(
        "select event_type from payment_webhooks where event=$1",
        [invoice.webhook_due],
      );
      if (pending?.event_type === "payment.paid") {
        await q(
          "update payment_webhooks set outcome='superseded' where event=$1",
          [e.id],
        );
        return;
      }
    }
    if (invoice.webhook_due)
      await q(
        "update payment_webhooks set outcome='superseded' where event=$1",
        [invoice.webhook_due],
      );
    await q(
      "update invoices set webhook_due=$2,payment_poll_attempt_at=null where id=$1",
      [invoice.id, e.id],
    );
  });
  res.sendStatus(200);
}

export async function deliveries() {
  return query(`select w.event,w.event_type,w.livemode,w.received,w.outcome,w.checked_at,
   w.invoice,i.status invoice_status from payment_webhooks w left join invoices i on i.id=w.invoice
   where w.event_type is not null order by w.received desc limit 50`);
}

export async function requeue(event) {
  check(validEventId(event) && mode() !== null, "Event tidak valid", 400);
  return tx(async (q) => {
    const [row] = await q(
      `select i.id,i.webhook_due from invoices i join payment_webhooks w on i.id=w.invoice
       where w.event=$1 and i.gateway='fintar' and i.livemode=$2 and w.livemode=$2
       and w.outcome in ('retry','checked','queued') and i.status<>'PAID' for update of i`,
      [event, mode()],
    );
    check(
      row && (!row.webhook_due || row.webhook_due === event),
      "Event tidak dapat diantrekan kembali",
      409,
    );
    await q(
      "update invoices set webhook_due=$2,payment_poll_attempt_at=null where id=$1",
      [row.id, event],
    );
    await q("update payment_webhooks set outcome='queued' where event=$1", [
      event,
    ]);
    return { ok: true };
  });
}
