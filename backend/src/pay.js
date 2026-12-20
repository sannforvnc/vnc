import { settleAccount } from "./account-sales.js";
import { paid } from "./vps/orders.js";
import { createHmac, timingSafeEqual, randomUUID } from "node:crypto";
import { query, tx, grant, check } from "./db.js";
import { settleTopup } from "./wallet.js";
import * as zetapay from "./gateways/zetapay.js";
import * as fintar from "./gateways/fintar.js";
import { selection, insertInvoice, legacyEnabled } from "./gateways/index.js";
const { gateway } = zetapay;
export { gateway };
export async function purchase(uid, pid, send = gateway, options = {}) {
  const [plan] = await query("select * from packages where id=$1 and active", [
    pid,
  ]);
  check(plan);
  return createInvoice(
    uid,
    pid,
    { ...plan, addon: false },
    "package",
    send,
    options,
  );
}
export function topUp(uid, amount, send = gateway, options = {}) {
  return createInvoice(
    uid,
    null,
    { name: "Top up saldo", price: amount },
    "topup",
    send,
    options,
  );
}
async function createInvoice(uid, pid, plan, kind, send, options) {
  const m = await selection(options, options.fetchImpl, send !== gateway);
  const id = await tx(async (q) => {
    if (m.code !== "qris_v1") {
      await q("select id from users where id=$1 for update", [uid]);
      const [prior] = await q(
        `select id from invoices where uid=$1 and kind=$2 and method=$3 and plan=$4
   and livemode=$5 and status in ('CREATING','UNKNOWN') limit 1`,
        [uid, kind, m.code, plan, fintar.mode()],
      );
      if (prior) return prior.id;
    }
    const id = randomUUID();
    await insertInvoice(q, id, uid, pid, plan, kind, m);
    return id;
  });
  return issueInvoice(id, plan, send, options.fetchImpl);
}

const issuing = new Map();
export async function issueInvoice(id, plan, send = gateway, fetchImpl) {
  if (issuing.has(id)) return issuing.get(id);
  const task = issue(id, send, fetchImpl).finally(() => issuing.delete(id));
  issuing.set(id, task);
  return task;
}
async function issue(id, send, fetchImpl) {
  const [i] = await query("select * from invoices where id=$1", [id]);
  check(i);
  if (!["UNKNOWN", "CREATING"].includes(i.status)) return { id };
  const modern = i.gateway === "fintar";
  check(
    modern || process.env.NODE_ENV !== "production",
    "Metode lama sudah ditutup",
    410,
  );
  try {
    const created = modern
      ? await fintar.create(
          i,
          (
            await query("select * from fintar_creates where invoice=$1", [id])
          )[0],
          fetchImpl,
        )
      : await zetapay.create(i, send);
    await tx(async (q) => {
      await q(
        `update invoices set provider=$2,total=$3,status='PENDING',expires=$4,payment=$5,fee=$6,net=$7
    where id=$1 and status in ('CREATING','UNKNOWN')`,
        [
          id,
          created.providerId,
          created.total,
          created.expires,
          created.payment,
          created.fee,
          created.net,
        ],
      );
      if (modern) await q("delete from fintar_creates where invoice=$1", [id]);
    });
    return { id };
  } catch (e) {
    const failed = modern && (e.permanent || e.status === 400);
    await tx(async (q) => {
      await q(
        "update invoices set status=$2, webhook_due=case when $2='FAILED' then null else webhook_due end where id=$1 and status in ('CREATING','UNKNOWN')",
        [id, failed ? "FAILED" : "UNKNOWN"],
      );
      if (failed) await q("delete from fintar_creates where invoice=$1", [id]);
    });
    throw e;
  }
}
export async function reconcile(id, uid, send = gateway, event, fetchImpl) {
  let [i] = await query(
    "select * from invoices where id=$1 and ($2::int is null or uid=$2)",
    [id, uid],
  );
  check(i);
  check(!event || i.gateway === "zetapay");
  if (i.status === "PAID") return { status: i.status };
  const modern = i.gateway === "fintar";
  if (!modern && process.env.NODE_ENV === "production")
    return { status: i.status };
  if (modern && !i.provider) {
    if (i.status === "FAILED") return { status: i.status };
    await issueInvoice(id, i.plan, send, fetchImpl);
    [i] = await query("select * from invoices where id=$1", [id]);
  }
  const r = modern
    ? await fintar.fetchStatus(i, fetchImpl)
    : await zetapay.fetchStatus(i, send);
  const d = r.data;
  check(
    r.order_id === id &&
      d?.order_id === id &&
      d.currency === "IDR" &&
      d.amount === i.plan.price &&
      d.invoice_id &&
      (!i.provider || i.provider === d.invoice_id) &&
      Number.isInteger(d.payable_amount) &&
      d.payable_amount >= d.amount &&
      (!i.total || i.total === d.payable_amount),
    "Invoice tidak cocok",
    409,
  );
  return tx(async (q) => {
    const [locked] = await q("select * from invoices where id=$1 for update", [
      id,
    ]);
    if (modern) fintar.verify(locked, r.raw);
    if (locked.status === "PAID") return { status: "PAID" };
    check(
      ["PAID", "FAILED", "EXPIRED", "PENDING"].includes(r.status) &&
        d.status === r.status,
    );
    check(
      (!locked.provider || locked.provider === d.invoice_id) &&
        (!locked.total || locked.total === d.payable_amount),
      "Identitas invoice berubah",
      409,
    );
    if (event)
      check(r.status === "PAID", "Status pembayaran belum dikonfirmasi", 409);
    if (r.status === "PAID") {
      const t = r.transaction;
      check(
        r.paid === true &&
          t?.transaction_id &&
          t.amount === d.payable_amount &&
          Date.parse(t.paid_at) <= Date.now() + 60000,
      );
      if (event) {
        check(
          event.invoice_id === d.invoice_id &&
            event.transaction_id === t.transaction_id &&
            event.amount === d.amount &&
            event.payable_amount === d.payable_amount &&
            event.currency === "IDR",
        );
        await q("insert into payment_webhooks(event,invoice) values($1,$2)", [
          event.event_id,
          id,
        ]);
      }
      await q("insert into payments values($1,$2,$3,$4)", [
        t.transaction_id,
        id,
        t.amount,
        t.paid_at,
      ]);
      if (locked.kind === "topup") await settleTopup(q, locked);
      else if (locked.kind === "cloud_account")
        await settleAccount(q, locked.plan.order);
      else if (locked.kind === "vps") await paid(q, locked.plan.order);
      else await grant(q, i.uid, i.plan, t.paid_at);
    }
    if (
      locked.webhook_due &&
      (r.status === "PAID" || locked.webhook_due === i.webhook_due)
    )
      await q(
        "update payment_webhooks set outcome=$2,checked_at=now() where event=$1",
        [locked.webhook_due, r.status === "PAID" ? "paid" : "checked"],
      );
    await q(
      // Never clear a newer webhook that arrived during the gateway request.
      `update invoices set status=$2,provider=$3,total=$4,expires=$5,
       payment_poll_verified_at=case when webhook_due is not null and $2 in ('FAILED','EXPIRED') then null else now() end,
       webhook_due=case when $2='PAID' or webhook_due=$8 then null else webhook_due end,
       fee=coalesce($6,fee),net=coalesce($7,net) where id=$1`,
      [
        id,
        r.status,
        d.invoice_id,
        d.payable_amount,
        d.expires_at,
        r.raw?.fee,
        r.raw?.net,
        i.webhook_due,
      ],
    );
    return { status: r.status };
  });
}
export async function callback(req, res) {
  const secret = process.env.CALLBACK_SECRET;
  const m = /^t=(\d+),\s*v1=([a-f0-9]{64})$/.exec(
    req.get("X-Gateway-Signature"),
  );
  check(
    legacyEnabled() &&
      secret &&
      m &&
      Math.abs(Date.now() / 1000 - Number(m[1])) < 300 &&
      timingSafeEqual(
        Buffer.from(m[2], "hex"),
        createHmac("sha256", secret)
          .update(m[1] + ".")
          .update(req.body)
          .digest(),
      ),
  );
  const e = JSON.parse(req.body);
  check(e.event === "payment.paid" && e.status === "PAID" && e.event_id);
  res.json(await reconcile(e.order_id, null, gateway, e));
}
