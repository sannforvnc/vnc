import { confirm } from "./mail-fixture.js";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import argon2 from "argon2";
import request from "supertest";
const schema = "accounts_" + randomBytes(8).toString("hex");
process.env.PGOPTIONS = "-c search_path=" + schema;
process.env.ADMIN_HOST = "admin.test";
process.env.VPS_SECRET_KEY = randomBytes(32).toString("base64");
process.env.GATEWAY_API_KEY = "fixture-only";
const { query, pool } = await import("./src/db.js");
const { app } = await import("./src/app.js");
const { orderAccount } = await import("./src/account-sales.js");
const { issueInvoice, reconcile } = await import("./src/pay.js");
function client(host = "customer.test") {
  const c = request.agent(app);
  return (method, path, body) => {
    const r = c[method]("/api/" + path)
      .set("Host", host)
      .set("Origin", "http://" + host);
    return body ? r.send(body) : r;
  };
}
test("encrypted account inventory, checkout, delivery and provider settlement", async (t) => {
  await query("create schema " + schema);
  t.after(async () => {
    await query("drop schema " + schema + " cascade");
    await pool.end();
  });
  execFileSync(process.execPath, ["backend/src/setup.js"]);
  const admin = client("admin.test"),
    alice = client(),
    bob = client(),
    operator = client("admin.test"),
    pass = randomUUID(),
    secret = "SYNTHETIC_PRIVATE_" + randomUUID();
  await query("insert into admins(email,hash) values($1,$2)", [
    "admin@test.example",
    await argon2.hash(pass),
  ]);
  await query(
    "insert into roles(name,permissions) values('limited',array['support'])",
  );
  await query("insert into admins(email,hash,role) values($1,$2,'limited')", [
    "operator@test.example",
    await argon2.hash(pass),
  ]);
  await admin("post", "login", {
    email: "admin@test.example",
    password: pass,
  }).expect(200);
  await operator("post", "login", {
    email: "operator@test.example",
    password: pass,
  }).expect(200);
  await alice("post", "register", {
    name: "A",
    email: "alice@test.example",
    password: pass,
  }).expect(200);
  await bob("post", "register", {
    name: "B",
    email: "bob@test.example",
    password: pass,
  }).expect(200);
  await confirm(alice.bind(null, "post"), "alice@test.example");
  await confirm(bob.bind(null, "post"), "bob@test.example");
  const [a] = await query(
    "select id from users where email='alice@test.example'",
  );
  const [b] = await query(
    "select id from users where email='bob@test.example'",
  );
  await query("update users set balance=50000 where id=any($1)", [
    [a.id, b.id],
  ]);
  const publicCatalog = await request(app)
    .get("/api/account-catalog")
    .expect(200);
  assert.equal(publicCatalog.body.length, 5);
  assert(publicCatalog.body.every((x) => x.stock === 0));
  await operator("get", "account-sales").expect(403);
  await admin("post", "account-sales/stock", {
    product: 1,
    login: "fixture",
    secret,
    password: "wrong",
  }).expect(403);
  const stock = () =>
    admin("post", "account-sales/stock", {
      product: 1,
      login: "fixture@example.test",
      secret,
      password: pass,
      instructions: "Uji",
    });
  await stock().expect(200);
  const row = (await query("select * from account_stock"))[0];
  assert(!JSON.stringify(row).includes(secret));
  assert(
    !JSON.stringify(
      (await admin("get", "account-sales").expect(200)).body,
    ).includes(secret),
  );
  const args = {
    requestId: randomUUID(),
    product: 1,
    price: 25000,
    payment: "wallet",
    terms: true,
  };
  await alice("post", "account-order", { ...args, terms: false }).expect(400);
  assert.equal(
    (await query("select count(*) n from account_orders"))[0].n,
    "0",
  );
  await Promise.all([
    alice("post", "account-order", args).expect(200),
    alice("post", "account-order", args).expect(200),
  ]);
  assert.equal(
    (await query("select balance from users where id=$1", [a.id]))[0].balance,
    "25000",
  );
  assert.equal(
    (
      await query(
        "select count(*) n from account_orders where terms_accepted is not null",
      )
    )[0].n,
    "1",
  );
  await bob("post", "account-reveal", {
    id: args.requestId,
    password: pass,
  }).expect(403);
  await alice("post", "account-reveal", {
    id: args.requestId,
    password: "incorrect",
  }).expect(403);
  const reveal = await alice("post", "account-reveal", {
    id: args.requestId,
    password: pass,
  }).expect(200);
  assert.equal(reveal.body.secret, secret);
  assert.equal(reveal.headers["cache-control"], "no-store");
  await assert.rejects(
    orderAccount(b.id, { ...args, requestId: randomUUID() }),
    /Stok/,
  );
  await stock().expect(200);
  const inputs = [a.id, b.id].map((uid) => ({
    uid,
    requestId: randomUUID(),
    product: 1,
    price: 25000,
    payment: "qris",
    terms: true,
  }));
  const orders = await Promise.all(inputs.map((o) => orderAccount(o.uid, o)));
  const response = (invoice) => {
    const d = {
      order_id: invoice,
      invoice_id: randomUUID(),
      amount: 25000,
      currency: "IDR",
      payable_amount: 25010,
      status: "PENDING",
      expires_at: new Date(Date.now() + 600000).toISOString(),
    };
    return d;
  };
  const ds = orders.map((o) => response(o.invoice));
  for (let i = 0; i < 2; i++)
    await issueInvoice(orders[i].invoice, { price: 25000 }, async () => ({
      data: ds[i],
    }));
  const paid = (i) => async () => ({
    order_id: orders[i].invoice,
    paid: true,
    status: "PAID",
    data: { ...ds[i], status: "PAID" },
    transaction: {
      transaction_id: randomUUID(),
      amount: 25010,
      paid_at: new Date().toISOString(),
    },
  });
  await Promise.all([
    reconcile(orders[0].invoice, a.id, paid(0)),
    reconcile(orders[1].invoice, b.id, paid(1)),
  ]);
  await reconcile(orders[1].invoice, b.id, paid(1));
  assert.deepEqual(
    (
      await query(
        "select status from account_orders where id=any($1::uuid[]) order by status",
        [orders.map((x) => x.id)],
      )
    ).map((x) => x.status),
    ["delivered", "refunded"],
  );
  assert.equal(
    (
      await query(
        "select count(*) n from wallet_entries where kind='account_refund'",
      )
    )[0].n,
    "1",
  );
  assert.equal(
    (
      await query(
        "select count(distinct order_id) n from account_stock where order_id is not null",
      )
    )[0].n,
    "2",
  );
  const list = await bob("get", "account-orders").expect(200);
  assert(!JSON.stringify(list.body).includes(secret));
  await admin("post", "account-sales/product", {
    name: "AWS 2 core",
    description: "",
    price: 60000,
    active: true,
    password: pass,
  }).expect(200);
});
