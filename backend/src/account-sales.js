import { fields, selection, insertInvoice } from "./gateways/index.js";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import argon2 from "argon2";
import { rateLimit } from "express-rate-limit";
import { query, tx, check } from "./db.js";
import { move } from "./wallet.js";
import { seal, unseal } from "./vps/crypto.js";
import { requireFactor } from "./factors.js";
const positive = z.coerce.number().int().positive().max(10000000),
  uid = z.uuid();
const limit = () =>
  rateLimit({ windowMs: 60000, limit: 10, keyGenerator: (r) => String(r.uid) });
async function reauth(req) {
  const [account] = await query(
    req.admin
      ? "select hash from admins where id=$1"
      : "select hash from users where id=$1",
    [req.uid],
  );
  check(
    account?.hash &&
      (await argon2.verify(
        account.hash,
        z.string().max(256).parse(req.body.password),
      )),
    "Verifikasi gagal",
    403,
  );
  await requireFactor(req.admin, req.uid, req.body.otp);
}
export async function settleAccount(q, id) {
  const [o] = await q("select * from account_orders where id=$1 for update", [
    id,
  ]);
  check(o);
  if (o.status !== "pending") return;
  const [stock] = await q(
    "select id from account_stock where product=$1 and order_id is null order by created,id for update limit 1",
    [o.product],
  );
  if (stock) {
    await q("update account_stock set order_id=$2 where id=$1", [stock.id, id]);
    await q(
      "update account_orders set status='delivered',delivered_at=now() where id=$1",
      [id],
    );
  } else {
    check(o.payment === "qris", "Stok habis", 409);
    await move(q, {
      uid: o.uid,
      kind: "account_refund",
      delta: o.price,
      accountOrder: id,
      note: "Pengembalian akun cloud",
    });
    await q("update account_orders set status='refunded' where id=$1", [id]);
  }
  await q("insert into notifications(uid,message) values($1,$2)", [
    o.uid,
    stock
      ? "Akun cloud siap. Buka Akun Saya untuk melihat akses."
      : "Stok akun habis. Dana dikembalikan ke saldo.",
  ]);
}
export async function orderAccount(user, input) {
  const b = z
    .object({
      requestId: uid,
      product: positive,
      price: positive,
      payment: z.enum(["wallet", "qris"]),
      ...fields,
      terms: z.literal(true),
    })
    .parse(input);
  const m = b.payment === "qris" ? await selection(b, undefined, true) : null;
  return tx(async (q) => {
    const [u] = await q(
      "select id from users where id=$1 and not suspended for update",
      [user],
    );
    check(u);
    const [previous] = await q("select * from account_orders where id=$1", [
      b.requestId,
    ]);
    if (previous) {
      if (previous.invoice)
        check(
          (
            await q("select method from invoices where id=$1", [
              previous.invoice,
            ])
          )[0]?.method === b.method,
          "Metode pesanan berbeda",
          409,
        );
      check(
        previous.uid === user &&
          previous.product === b.product &&
          previous.price === b.price &&
          previous.payment === b.payment,
        "ID pesanan sudah digunakan",
        409,
      );
      return { id: previous.id, invoice: previous.invoice };
    }
    const [p] = await q(
      "select * from account_products where id=$1 and active and price=$2 for share",
      [b.product, b.price],
    );
    check(p, "Harga berubah atau produk belum tersedia", 409);
    check(
      (
        await q(
          "select 1 from account_stock where product=$1 and order_id is null limit 1",
          [b.product],
        )
      ).length,
      "Stok habis",
      409,
    );
    const invoice = b.payment === "qris" ? randomUUID() : null;
    if (invoice)
      await insertInvoice(
        q,
        invoice,
        user,
        null,
        { name: p.name, price: p.price, order: b.requestId },
        "cloud_account",
        m,
      );
    await q(
      "insert into account_orders(id,uid,product,price,payment,invoice,status,terms_accepted) values($1,$2,$3,$4,$5,$6,'pending',now())",
      [b.requestId, user, p.id, p.price, b.payment, invoice],
    );
    if (!invoice) {
      await move(q, {
        uid: user,
        kind: "account_purchase",
        delta: -p.price,
        accountOrder: b.requestId,
        note: p.name,
      });
      await settleAccount(q, b.requestId);
    }
    return { id: b.requestId, invoice, issue: !!invoice, price: p.price };
  });
}
export function accountSales(api, customer, admin, issueInvoice) {
  customer.post("/account-order", limit(), async (req, res) => {
    if (req.body.payment === "qris") await selection(req.body);
    const result = await orderAccount(req.uid, req.body);
    if (result.issue) await issueInvoice(result.invoice, result);
    res.json({ id: result.id, invoice: result.invoice });
  });
  customer.get("/account-orders", async ({ uid }, res) =>
    res.json(
      await query(
        "select o.id,o.status,o.invoice,o.price,o.created,o.delivered_at,p.name,i.status invoice_status from account_orders o join account_products p on p.id=o.product left join invoices i on i.id=o.invoice where o.uid=$1 order by o.created desc limit 100",
        [uid],
      ),
    ),
  );
  customer.post("/account-reveal", limit(), async (req, res) => {
    await reauth(req);
    const [s] = await query(
      "select s.id,s.secret from account_stock s join account_orders o on o.id=s.order_id where o.id=$1 and o.uid=$2 and o.status='delivered'",
      [uid.parse(req.body.id), req.uid],
    );
    check(s);
    res
      .set("Cache-Control", "no-store")
      .json(JSON.parse(unseal(s.secret, "account-stock:" + s.id)));
  });
  admin.use("/account-sales", (req, res, next) => {
    check(req.account.role === "superadmin");
    next();
  });
  admin.get("/account-sales", async (req, res) =>
    res.json({
      products: await query(
        `select p.*,count(s.id)::int stock from account_products p left join account_stock s on s.product=p.id and s.order_id is null group by p.id order by p.id`,
      ),
      orders: await query(
        "select o.id,o.uid,o.status,o.price,o.created,p.name from account_orders o join account_products p on p.id=o.product order by o.created desc limit 100",
      ),
    }),
  );
  admin.post("/account-sales/product", limit(), async (req, res) => {
    await reauth(req);
    const b = z
      .object({
        id: positive.optional(),
        name: z.string().trim().min(1).max(100),
        description: z.string().trim().max(600),
        price: positive.nullable(),
        active: z.boolean(),
      })
      .parse(req.body);
    check(!b.active || b.price, "Isi harga sebelum mengaktifkan");
    await tx(async (q) => {
      const r = await q(
        b.id
          ? "update account_products set name=$2,description=$3,price=$4,active=$5 where id=$1 returning id"
          : "insert into account_products(name,description,price,active) values($1,$2,$3,$4) returning id",
        b.id
          ? [b.id, b.name, b.description, b.price, b.active]
          : [b.name, b.description, b.price, b.active],
      );
      check(r.length);
      await q("insert into audit_logs(aid,action) values($1,$2)", [
        req.uid,
        "Simpan produk akun cloud #" + r[0].id,
      ]);
    });
    res.json({ ok: true });
  });
  admin.post("/account-sales/stock", limit(), async (req, res) => {
    await reauth(req);
    const b = z
      .object({
        product: positive,
        login: z.string().trim().min(1).max(200),
        secret: z.string().min(1).max(4000),
        instructions: z.string().max(1000).default(""),
      })
      .parse(req.body);
    const stock = randomUUID();
    await tx(async (q) => {
      check(
        (await q("select 1 from account_products where id=$1", [b.product]))
          .length,
      );
      await q("insert into account_stock(id,product,secret) values($1,$2,$3)", [
        stock,
        b.product,
        seal(
          JSON.stringify({
            login: b.login,
            secret: b.secret,
            instructions: b.instructions,
          }),
          "account-stock:" + stock,
        ),
      ]);
      await q("insert into audit_logs(aid,action) values($1,$2)", [
        req.uid,
        "Tambah stok akun cloud " + stock,
      ]);
    });
    res.json({ ok: true });
  });
  admin.get("/account-sales/stock", async ({ query: params }, res) =>
    res.json(
      await query(
        "select id,product,created from account_stock where product=$1 and order_id is null order by created",
        [positive.parse(params.product)],
      ),
    ),
  );
  admin.post("/account-sales/remove", limit(), async (req, res) => {
    await reauth(req);
    await tx(async (q) => {
      const r = await q(
        "delete from account_stock where id=$1 and order_id is null returning id",
        [uid.parse(req.body.id)],
      );
      check(r.length, "Stok tidak tersedia", 409);
      await q("insert into audit_logs(aid,action) values($1,$2)", [
        req.uid,
        "Hapus stok akun cloud " + r[0].id,
      ]);
    });
    res.json({ ok: true });
  });
}

export function accountCatalog(api) {
  api.get("/account-catalog", async (req, res) =>
    res.json(
      await query(
        `select p.id,p.name,p.description,p.price, count(s.id)::int stock from account_products p left join account_stock s on s.product=p.id and s.order_id is null where p.active and p.price is not null group by p.id order by p.id`,
      ),
    ),
  );
}
