import { settleAccount } from "./account-sales.js";
import { paid } from "./vps/orders.js";
import { createHmac, timingSafeEqual, randomUUID } from "node:crypto";
import { query, tx, grant, check, checkPackageEligibility } from "./db.js";
import { settleTopup } from "./wallet.js";
export async function gateway(path, body) {
  check(process.env.GATEWAY_API_KEY, "QRIS belum tersedia", 503);
  const res = await fetch("https://zeetasi.qzz.io/" + path, {
    method: "POST",
    headers: {
      "X-API-Key": process.env.GATEWAY_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  });
  const data = await res.json();
  check(res.ok && data.success, "Gateway tidak dapat memproses invoice", 502);
  return data;
}
export async function purchase(uid, pid, send = gateway) {
  const [plan] = await query("select * from packages where id=$1 and active", [
    pid,
  ]);
  check(plan);
  await checkPackageEligibility(query, uid, plan);
  return createInvoice(uid, pid, plan, "package", send);
}
export function topUp(uid, amount, send = gateway) {
  check(
    Number.isSafeInteger(amount) && amount >= 1 && amount <= 10000000,
    "Nominal top up tidak valid",
    400,
  );
  return createInvoice(
    uid,
    null,
    { name: "Top up saldo", price: amount },
    "topup",
    send,
  );
}
async function createInvoice(uid, pid, plan, kind, send) {
  const id = randomUUID();
  await query(
    "insert into invoices(id,uid,pid,plan,kind) values($1,$2,$3,$4,$5)",
    [id, uid, pid, plan, kind],
  );
  return issueInvoice(id, plan, send);
}
export async function issueInvoice(id, plan, send = gateway) {
  try {
    const { data: d } = await send("create-qris", {
      order_id: id,
      amount: plan.price,
    });
    check(
      d?.order_id === id &&
        d.amount === plan.price &&
        d.currency === "IDR" &&
        d.status === "PENDING" &&
        Number.isInteger(d.payable_amount) &&
        d.payable_amount >= plan.price &&
        Date.parse(d.expires_at) > Date.now() &&
        d.invoice_id,
    );
    await query(
      `update invoices set provider=$2,total=$3,status='PENDING',expires=$4 where id=$1 and status='CREATING'`,
      [id, d.invoice_id, d.payable_amount, d.expires_at],
    );
    return { id };
  } catch (e) {
    await query(
      "update invoices set status='UNKNOWN' where id=$1 and status='CREATING'",
      [id],
    );
    throw e;
  }
}
export async function reconcile(id, uid, send = gateway, event) {
  const [i] = await query(
    "select * from invoices where id=$1 and ($2::int is null or uid=$2)",
    [id, uid],
  );
  check(i);
  if (i.status === "PAID") return { status: i.status };
  const r = await send("check-payment", { order_id: id });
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
    await q(
      "update invoices set status=$2,provider=$3,total=$4,expires=$5 where id=$1",
      [id, r.status, d.invoice_id, d.payable_amount, d.expires_at],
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
