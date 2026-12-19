import { randomUUID } from "node:crypto";
import { check, grant, tx } from "./db.js";

async function lockWallet(q, uid, allowSuspended = false) {
  const [user] = await q(
    "select balance,suspended from users where id=$1 for no key update",
    [uid],
  );
  check(
    user && (allowSuspended || !user.suspended),
    "Akun tidak tersedia",
    403,
  );
  return user.balance;
}

export async function move(
  q,
  {
    requestId = randomUUID(),
    uid,
    kind,
    delta,
    invoice = null,
    vpsOrder = null,
    accountOrder = null,
    pid = null,
    aid = null,
    note,
  },
) {
  const [user] = await q(
    "update users set balance=balance+$2::numeric where id=$1 and balance+$2::numeric >= 0 returning balance",
    [uid, delta],
  );
  check(user, "Saldo tidak cukup", 409);
  const [entry] = await q(
    "insert into wallet_entries(id,uid,kind,amount,balance_after,invoice,pid,aid,note,vps_order,account_order) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning *",
    [
      requestId,
      uid,
      kind,
      delta,
      user.balance,
      invoice,
      pid,
      aid,
      note,
      vpsOrder,
      accountOrder,
    ],
  );
  return entry;
}

async function prior(q, requestId, matches) {
  const [entry] = await q("select * from wallet_entries where id=$1", [
    requestId,
  ]);
  check(!entry || matches(entry), "ID transaksi sudah digunakan", 409);
  return entry;
}

export function buyWithBalance(uid, pid, requestId, expectedPrice) {
  return tx(async (q) => {
    await lockWallet(q, uid);
    const existing = await prior(
      q,
      requestId,
      (e) =>
        e.uid === uid &&
        e.kind === "purchase" &&
        e.pid === pid &&
        e.amount === String(-expectedPrice),
    );
    if (existing) return existing;
    const [plan] = await q("select * from packages where id=$1 and active", [
      pid,
    ]);
    check(
      plan && plan.price > 0 && plan.days > 0 && plan.slots > 0,
      "Paket tidak tersedia",
      409,
    );
    check(
      plan.price === expectedPrice,
      "Harga paket berubah. Muat ulang halaman sebelum membeli.",
      409,
    );
    const entry = await move(q, {
      requestId,
      uid,
      kind: "purchase",
      delta: String(-plan.price),
      pid,
      note: plan.name,
    });
    await grant(q, uid, { ...plan, addon: false }, entry.created);
    return entry;
  });
}

export function creditBalance(uid, aid, amount, note, requestId) {
  return tx(async (q) => {
    await lockWallet(q, uid, true);
    const existing = await prior(
      q,
      requestId,
      (e) =>
        e.uid === uid &&
        e.aid === aid &&
        e.kind === "credit" &&
        e.amount === amount &&
        e.note === note,
    );
    return (
      existing ||
      move(q, { requestId, uid, kind: "credit", delta: amount, aid, note })
    );
  });
}

// Called only inside the same transaction that settles and locks the invoice.
export async function settleTopup(q, invoice) {
  await lockWallet(q, invoice.uid, true);
  return move(q, {
    uid: invoice.uid,
    kind: "topup",
    delta: String(invoice.plan.price),
    invoice: invoice.id,
    note:
      "Top up " +
      (invoice.method === "qris_v1"
        ? "QRIS v1"
        : invoice.method === "qris_v2"
          ? "QRIS v2"
          : "VA " + invoice.method.slice(3).toUpperCase()),
  });
}
