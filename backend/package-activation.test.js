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

test("extra sessions require a base plan before payment", async () => {
  const customer = request.agent(app);
  const post = (path, body) =>
    customer
      .post("/api/" + path)
      .set("Host", "customer.test")
      .set("Origin", "http://customer.test")
      .send(body);
  await post("register", {
    name: "Test Activation",
    email: "activation@example.test",
    password: randomUUID(),
  }).expect(200);
  await query("update users set balance=10000 where id=1");
  const [{ id }] = await query(
    "insert into packages(name,days,price,slots,addon) values('Sesi tambahan',2,1000,2,true) returning id",
  );
  const buy = { id, price: 1000, requestId: randomUUID() };
  const me = async () =>
    (await customer.get("/api/me").set("Host", "customer.test").expect(200))
      .body;

  await post("wallet/buy", buy).expect(409);
  let contacted = false;
  await assert.rejects(
    purchase(1, id, async () => {
      contacted = true;
    }),
    /Aktifkan paket utama/,
  );
  assert.equal(contacted, false);
  const before = await me();
  assert.equal(before.wallet.balance, "10000");
  assert.deepEqual(before.wallet.entries, []);
  assert.deepEqual(before.invoices, []);
  assert.equal(before.sub, undefined);

  await post("wallet/buy", {
    id: 1,
    price: 3000,
    requestId: randomUUID(),
  }).expect(200);
  await post("wallet/buy", buy).expect(200);
  await post("wallet/buy", buy).expect(200);
  assert.equal((await me()).sub.quota, 3);
  assert.equal((await me()).wallet.balance, "6000");

  const provider = randomUUID();
  const details = (id, status) => ({
    order_id: id,
    invoice_id: provider,
    currency: "IDR",
    amount: 1000,
    payable_amount: 1001,
    status,
    expires_at: new Date(Date.now() + 600000).toISOString(),
  });
  const invoice = await purchase(1, id, async (_, { order_id }) => ({
    data: details(order_id, "PENDING"),
  }));
  await query(
    "update subscriptions set expires=now()-interval '1 second' where uid=1",
  );
  await post("wallet/buy", { ...buy, requestId: randomUUID() }).expect(409);
  await post("wallet/buy", buy).expect(200);
  const send = async () => ({
    order_id: invoice.id,
    status: "PAID",
    paid: true,
    data: details(invoice.id, "PAID"),
    transaction: {
      transaction_id: "fixture-addon",
      amount: 1001,
      paid_at: new Date().toISOString(),
    },
  });
  await reconcile(invoice.id, 1, send);
  await reconcile(invoice.id, 1, send);
  const missingTopup = randomUUID();
  await query(
    `insert into invoices(id,uid,kind,plan,status)
     values($1,1,'topup','{"name":"Top up saldo","price":1000}','PAID')`,
    [missingTopup],
  );
  const report = JSON.parse(
    execFileSync(
      process.execPath,
      ["backend/src/check-package-activation.js", "1"],
      { encoding: "utf8" },
    ),
  );
  assert.equal(report.checks.addon_without_active_base, true);
  assert.equal(report.quota, 0);
  assert.equal(report.addons.length, 2);
  assert.equal(report.invoices.find((i) => i.id === invoice.id).status, "PAID");
  assert.deepEqual(report.checks.paid_topup_without_wallet_entry, [
    missingTopup,
  ]);
  assert.deepEqual(report.checks.paid_without_payment_record, [missingTopup]);
  assert.equal(report.account.balance, "6000");
  assert.equal((await me()).wallet.balance, "6000");

  await post("wallet/buy", {
    id: 1,
    price: 3000,
    requestId: randomUUID(),
  }).expect(200);
  assert.equal((await me()).sub.quota, 5);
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
  const [{ id: uid }] = await query(
    "update users set balance=63000 where email='long@example.test' returning id",
  );
  execFileSync(process.execPath, ["backend/src/seed-starter.js"]);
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
        "Kuota sesi paket penuh. Hentikan sesi aktif atau beli sesi tambahan.",
    },
  );
  await query("update emulator_instances set ended=now() where id=$1", [
    session.id,
  ]);
  assert.ok(
    (await reserveSession(uid, game, null, null, { template: true })).id,
  );
});
