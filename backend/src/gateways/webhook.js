import { createHmac, timingSafeEqual } from "node:crypto";
import { check, tx } from "../db.js";
import { mode } from "./fintar.js";
import { reconcile } from "../pay.js";

function authentic(raw, header, secret) {
  if (!secret || !Buffer.isBuffer(raw) || !header) return false;
  const [stamp, ...signatures] = header.split(/\s*,\s*/);
  if (
    !/^t=\d+$/.test(stamp) ||
    Math.abs(Math.floor(Date.now() / 1000) - Number(stamp.slice(2))) > 300
  )
    return false;
  const mac = createHmac("sha256", secret)
    .update(stamp.slice(2) + ".")
    .update(raw)
    .digest();
  return signatures.some(
    (s) =>
      /^v1=[0-9a-f]{64}$/i.test(s) &&
      timingSafeEqual(mac, Buffer.from(s.slice(3), "hex")),
  );
}
export async function webhook(req, res) {
  const live = mode();
  const secret = live
    ? process.env.FINTAR_WEBHOOK_SECRET
    : process.env.FINTAR_WEBHOOK_SECRET_TEST;
  check(
    live !== null &&
      authentic(req.body, req.get("Fintar-Signature-V1"), secret),
    "Webhook tidak valid",
    401,
  );
  let e;
  try {
    e = JSON.parse(req.body);
  } catch {
    return res.sendStatus(400);
  }
  check(
    typeof e?.id === "string" &&
      e.id &&
      e.id === req.get("Fintar-Event-Id") &&
      typeof e.type === "string" &&
      typeof e.livemode === "boolean",
    "Webhook tidak valid",
    400,
  );
  if (e.livemode !== live) return res.sendStatus(200);
  const id = await tx(async (q) => {
    const relevant = [
      "payment.paid",
      "payment.expired",
      "payment.failed",
    ].includes(e.type);
    const [invoice] =
      relevant &&
      /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(
        e.data?.external_id,
      ) &&
      typeof e.data?.payment_request_id === "string"
        ? await q(
            `select id from invoices where gateway='fintar' and livemode=$1
  and id=$2 and (provider=$3 or (provider is null and status in ('CREATING','UNKNOWN'))) for update`,
            [live, e.data?.external_id, e.data?.payment_request_id],
          )
        : [];
    const [fresh] = await q(
      "insert into payment_webhooks(event,invoice) values($1,$2) on conflict do nothing returning event",
      [e.id, invoice?.id],
    );
    if (!fresh || !invoice) return;
    // Commit a durable retry together with deduplication, even for a late paid signal.
    const [due] = await q(
      "update invoices set webhook_due=$2,payment_poll_attempt_at=null where id=$1 and status<>'PAID' returning id",
      [invoice.id, e.id],
    );
    return due?.id;
  });
  if (id) {
    try {
      await reconcile(id, null);
    } catch (error) {
      console.warn(
        "Konfirmasi tertunda:",
        id,
        error.code || error.name,
        error.requestId,
      );
    }
  }
  res.sendStatus(200);
}
