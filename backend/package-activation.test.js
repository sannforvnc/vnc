import { confirm } from "./mail-fixture.js";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import request from "supertest";

const schema = "activation_" + randomUUID().replaceAll("-", "");
process.env.PGOPTIONS = "-c search_path=" + schema;
const { pool, query } = await import("./src/db.js");
const { app } = await import("./src/app.js");
const { purchase, reconcile } = await import("./src/pay.js");

test.before(async () => {
  await query("create schema " + schema);
  execFileSync(process.execPath, ["backend/src/setup.js"]);
});
test.after(async () => {
  await query("drop schema " + schema + " cascade");
  await pool.end();
});

test("new purchases activate standalone rentals and old QRIS invoices retain their terms", async () => {
  async function account(name) {
    const customer = request.agent(app);
    const post = (path, body) =>
      customer
        .post("/api/" + path)
        .set("Host", "customer.test")
        .set("Origin", "http://customer.test")
        .send(body);
    const email = name.toLowerCase() + "@example.test";
    await post("register", { name, email, password: randomUUID() }).expect(200);
    await confirm(post, email);
    const [{ id: uid }] = await query(
      "update users set balance=10000 where email=$1 returning id",
      [email],
    );
    const me = async () =>
      (await customer.get("/api/me").set("Host", "customer.test").expect(200))
        .body;
    return { uid, post, me };
  }
  const wallet = await account("Wallet");
  const qris = await account("QRIS");
  const legacy = await account("Legacy");
  // Simulate an old catalog row, even if the data migration normalized existing rows.
  const [plan] = await query(
    "insert into packages(name,days,price,slots,addon) values('Promo 30',30,1000,2,true) returning *",
  );
  const buy = { id: plan.id, price: 1000, requestId: randomUUID() };
  const { body: entry } = await wallet.post("wallet/buy", buy).expect(200);
  await wallet.post("wallet/buy", buy).expect(200);
  let me = await wallet.me();
  assert.equal(me.wallet.balance, "9000");
  assert.equal(me.sub.quota, 2);
  const [{ expiry }] = await query(
    "select $1::timestamptz+interval '30 days' as expiry",
    [entry.created],
  );
  assert.equal(me.sub.expires, expiry.toISOString());
  await wallet
    .post("wallet/buy", { ...buy, requestId: randomUUID() })
    .expect(200);
  me = await wallet.me();
  const [{ expiry: extended }] = await query(
    "select $1::timestamptz+interval '30 days' as expiry",
    [expiry],
  );
  assert.equal(me.sub.expires, extended.toISOString());
  assert.equal(me.sub.quota, 2);

  const details = (id, provider, status) => ({
    order_id: id,
    invoice_id: provider,
    currency: "IDR",
    amount: 1000,
    payable_amount: 1001,
    status,
    expires_at: new Date(Date.now() + 600000).toISOString(),
  });
  const provider = randomUUID();
  const invoice = await purchase(
    qris.uid,
    plan.id,
    async (_, { order_id }) => ({
      data: details(order_id, provider, "PENDING"),
    }),
  );
  const paidAt = new Date().toISOString();
  const paid = (id, providerId) => async () => ({
    order_id: id,
    status: "PAID",
    paid: true,
    data: details(id, providerId, "PAID"),
    transaction: { transaction_id: id, amount: 1001, paid_at: paidAt },
  });
  assert.equal((await qris.me()).sub, undefined);
  await reconcile(invoice.id, qris.uid, paid(invoice.id, provider));
  await reconcile(invoice.id, qris.uid, paid(invoice.id, provider));
  const purchased = await qris.me();
  assert.equal(purchased.sub.quota, 2);
  const [{ expiry: qrisExpiry }] = await query(
    "select $1::timestamptz+interval '30 days' as expiry",
    [paidAt],
  );
  assert.equal(purchased.sub.expires, qrisExpiry.toISOString());

  const legacyInvoice = randomUUID();
  const legacyProvider = randomUUID();
  await query(
    "insert into invoices(id, uid, pid, plan, kind, status, provider, total) values($1,$2,$3,$4,'package','PENDING',$5,1001)",
    [legacyInvoice, legacy.uid, plan.id, plan, legacyProvider],
  );
  await reconcile(
    legacyInvoice,
    legacy.uid,
    paid(legacyInvoice, legacyProvider),
  );
  assert.equal((await legacy.me()).sub, undefined);
  const missingTopup = randomUUID();
  await query(
    `insert into invoices(id,uid,kind,plan,status)
     values($1,$2,'topup','{"name":"Top up saldo","price":1000}','PAID')`,
    [missingTopup, legacy.uid],
  );
  const report = JSON.parse(
    execFileSync(
      process.execPath,
      ["backend/src/check-package-activation.js", String(legacy.uid)],
      { encoding: "utf8" },
    ),
  );
  assert.equal(report.checks.addon_without_active_base, true);
  assert.equal(report.addons.length, 1);
  assert.deepEqual(report.checks.paid_topup_without_wallet_entry, [
    missingTopup,
  ]);
  assert.deepEqual(report.checks.paid_without_payment_record, [missingTopup]);
  assert.equal(
    report.invoices.find((i) => i.id === legacyInvoice).status,
    "PAID",
  );
});

test("a daily plan extends by 30 and 60 days without allocating a second slot", async () => {
  const customer = request.agent(app);
  const post = (path, body) =>
    customer
      .post("/api/" + path)
      .set("Host", "customer.test")
      .set("Origin", "http://customer.test")
      .send(body);
  await post("register", {
    name: "Long Term",
    email: "long@example.test",
    password: randomUUID(),
  }).expect(200);
  await confirm(post, "long@example.test");
  const [{ id: uid }] = await query(
    "update users set balance=63000 where email='long@example.test' returning id",
  );
  const { upload } = await import("./src/archive.js");
  const buffer = (await import("node:fs")).readFileSync("game/Orbit.jar");
  await upload(null, {
    jar: [{ originalname: "Orbit.jar", buffer, size: buffer.length }],
  }, {});
  const [{ id: game }] = await query(
    "select id from games order by id limit 1",
  );
  const { reserveSession } = await import("./src/runtime.js");
  const me = async () =>
    (await customer.get("/api/me").set("Host", "customer.test").expect(200))
      .body;

  const dailyPurchase = { id: 1, price: 3000, requestId: randomUUID() };
  await post("wallet/buy", dailyPurchase).expect(200);
  const daily = await me();
  assert.equal(daily.sub.name, "Harian");

  const purchase30 = { id: 4, price: 60000, requestId: randomUUID() };
  await post("wallet/buy", purchase30).expect(200);
  await post("wallet/buy", purchase30).expect(200);
  const monthly = await me();
  assert.equal(monthly.wallet.balance, "0");
  assert.equal(monthly.sub.name, "Bulanan");
  assert.equal(monthly.sub.quota, 1);
  const [[{ expected: expires30 }], [{ expected: expires90 }]] =
    await Promise.all(
      [30, 90].map((days) =>
        query("select $1::timestamptz+make_interval(days=>$2) as expected", [
          daily.sub.expires,
          days,
        ]),
      ),
    );
  assert.equal(monthly.sub.expires, expires30.toISOString());

  const session = await reserveSession(uid, game, null, null, {
    template: true,
  });
  assert.equal((await me()).sub.used, 1);

  const provider = randomUUID();
  const details = (id, status) => ({
    order_id: id,
    invoice_id: provider,
    currency: "IDR",
    amount: 110000,
    payable_amount: 110001,
    status,
    expires_at: new Date(Date.now() + 600000).toISOString(),
  });
  const invoice = await purchase(uid, 5, async (_, { order_id }) => ({
    data: details(order_id, "PENDING"),
  }));
  const confirmPayment = async () => ({
    order_id: invoice.id,
    status: "PAID",
    paid: true,
    data: details(invoice.id, "PAID"),
    transaction: {
      transaction_id: randomUUID(),
      amount: 110001,
      paid_at: new Date().toISOString(),
    },
  });
  assert.deepEqual(await reconcile(invoice.id, uid, confirmPayment), {
    status: "PAID",
  });
  assert.deepEqual(await reconcile(invoice.id, uid, confirmPayment), {
    status: "PAID",
  });
  const renewed = await me();
  assert.equal(renewed.sub.name, "Ekstra");
  assert.equal(renewed.sub.expires, expires90.toISOString());
  assert.equal(renewed.sub.quota, 1);
  assert.equal(renewed.sub.used, 1);
  await assert.rejects(
    reserveSession(uid, game, null, null, { template: true }),
    {
      status: 409,
      message:
        "Kuota sesi paket penuh. Hentikan sesi aktif atau pilih paket dengan lebih banyak slot.",
    },
  );
  await query("update emulator_instances set ended=now() where id=$1", [
    session.id,
  ]);
  assert.ok(
    (await reserveSession(uid, game, null, null, { template: true })).id,
  );
});
