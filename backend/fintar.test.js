import { confirm } from "./mail-fixture.js";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHmac } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import request from "supertest";
import { setTimeout as sleep } from "node:timers/promises";

const schema = "pay_" + randomUUID().replaceAll("-", "");
process.env.PGOPTIONS = "-c search_path=" + schema;
const secret = randomUUID();
Object.assign(process.env, {
  FINTAR_API_KEY: "ft_test_" + randomUUID(),
  FINTAR_WEBHOOK_SECRET_TEST: secret,
  FINTAR_FEE_BEARER: "customer",
  GATEWAY_API_KEY: randomUUID(),
});
const { query, pool } = await import("./src/db.js");
const { app } = await import("./src/app.js");
const { reconcile, topUp } = await import("./src/pay.js");
const {
  bankName,
  today,
  request: send,
} = await import("./src/gateways/fintar.js");
const { pollPayments } = await import("./src/payment-poller.js");
const agent = request.agent(app);
const post = (path, body) =>
  agent
    .post("/api/" + path)
    .set("Origin", "http://customer.test")
    .set("Host", "customer.test")
    .send(body);
const me = () => agent.get("/api/me").set("Host", "customer.test").expect(200);
const remote = new Map(),
  creates = [];
let timeout = false;
async function fake(url, opts) {
  if (url.endsWith("/payment_methods"))
    return Response.json({
      data: [
        { code: "qris", type: "qr", min_amount: 1000, max_amount: 10000000 },
        {
          code: "va_bri",
          display_name: "Bank BRI",
          type: "payment_code",
          min_amount: 12000,
          max_amount: 10000000,
        },
      ],
    });
  if (opts.method === "GET")
    return Response.json(remote.get(url.split("/").pop()));
  const b = JSON.parse(opts.body);
  creates.push({ key: opts.headers["Idempotency-Key"], b });
  if (timeout) throw Error("timeout");
  const price = b.order_items[0].price,
    fee = 250,
    merchant = b.fee_bearer === "merchant";
  const id = "payreq_" + b.external_id;
  const d = {
    id,
    status: "pending",
    livemode: false,
    external_id: b.external_id,
    currency: "IDR",
    amount: merchant ? price : price + fee,
    net: merchant ? price - fee : price,
    fee,
    fee_bearer: b.fee_bearer,
    payment_method: b.payment_methods[0],
    payment:
      b.payment_methods[0] === "qris"
        ? { type: "qr", qr_string: "fixture" }
        : {
            type: "payment_code",
            bank: "bri",
            display_name: "Bank BRI",
            payment_code: "000123",
          },
    instructions: { title: "Bayar", steps: ["Langkah"] },
    expires_at: new Date(Date.now() + 3600000).toISOString(),
  };
  remote.set(id, d);
  return Response.json(d, { status: 201 });
}
const row = async (id) =>
  (await query("select * from invoices where id=$1", [id]))[0];
const pay = (d) =>
  Object.assign(d, { status: "succeeded", paid_at: new Date().toISOString() });
const event = (d, type = "payment.paid") => ({
  id: "evt_" + randomUUID(),
  type,
  livemode: false,
  data: { payment_request_id: d.id, external_id: d.external_id },
});
function hook(e, { age = 0, bad = false, empty = false } = {}) {
  const raw = JSON.stringify(e, null, 2),
    stamp = Math.floor(Date.now() / 1000) - age;
  const sig = createHmac("sha256", bad ? randomUUID() : secret)
    .update(stamp + "." + raw)
    .digest("hex");
  return request(app)
    .post("/api/fintar/webhook")
    .set("Content-Type", "application/json")
    .set("Fintar-Event-Id", e.id)
    .set(
      "Fintar-Signature-V1",
      empty ? "" : "t=" + stamp + ",v1=" + "0".repeat(64) + ",v1=" + sig,
    )
    .send(raw);
}
test("nama VA", () => {
  for (const [name, expected] of [
    ["Budi & Co.", "Budi Co"],
    ["José", "Jose"],
    ["李", "budi"],
    ["a".repeat(40), "a".repeat(30)],
  ])
    assert.equal(bankName(name, "budi@test.id"), expected);
  assert.equal(bankName("🙂", "11@test.id"), "Pelanggan ZetaVNC");
});
test("migrasi, checkout dan konfirmasi", async (t) => {
  await query("create schema " + schema);
  const original = global.fetch;
  t.after(async () => {
    global.fetch = original;
    await query("drop schema " + schema + " cascade");
    await pool.end();
  });
  await query("create table migrations(name text primary key)");
  for (const f of readdirSync("database/migrations")
    .sort()
    .filter((f) => f < "029")) {
    await query(readFileSync("database/migrations/" + f, "utf8"));
    await query("insert into migrations values($1)", [f]);
  }
  const old = randomUUID(),
    provider = randomUUID();
  await query(
    "insert into users(name,email,hash) values('old','old@example.net','x')",
  );
  await query(
    "insert into invoices(id,provider,uid,kind,plan,status,total) values($1,$2,1,'topup',$3,'PENDING',101)",
    [old, provider, { price: 100, name: "Top up saldo" }],
  );
  for (let i = 0; i < 2; i++)
    execFileSync(process.execPath, ["backend/src/setup.js"]);
  assert.equal((await row(old)).method, "qris_v1");
  await reconcile(old, 1, async () => ({
    paid: true,
    order_id: old,
    status: "PAID",
    data: {
      order_id: old,
      status: "PAID",
      invoice_id: provider,
      amount: 100,
      payable_amount: 101,
      currency: "IDR",
    },
    transaction: { transaction_id: provider, amount: 101, paid_at: new Date() },
  }));
  assert.equal((await row(old)).status, "PAID");
  const auth = {
    email: "budi@example.net",
    name: "Budi & Co.",
    password: randomUUID(),
  };
  await post("register", auth).expect(200);
  await confirm(post, auth.email);
  global.fetch = fake;
  const top = (method, amount, extra = {}) =>
    post("wallet/topup", { method, amount, ...extra });
  const create = async (method = "qris_v2", amount = 1000, extra) => {
    const { body } = await top(method, amount, extra).expect(200);
    return remote.get("payreq_" + body.id);
  };
  await t.test(
    "produksi hanya menawarkan Fintar meski key lama masih dipasang",
    async () => {
      const previous = process.env.NODE_ENV;
      process.env.NODE_ENV = "production";
      try {
        assert.deepEqual(
          (await me()).body.methods.map((m) => m.code),
          ["qris_v2", "va_bri"],
        );
        await top("qris_v1", 1000).expect(503);
        const { body } = await post("wallet/topup", { amount: 1523 }).expect(
          200,
        );
        const invoice = await row(body.id);
        assert.equal(invoice.gateway, "fintar");
        assert.equal(invoice.method, "qris_v2");
      } finally {
        if (previous === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = previous;
      }
    },
  );
  await t.test("metode aktif dan batas", async () => {
    assert.deepEqual(
      (await me()).body.methods.map((x) => x.min),
      [500, 1000, 12000],
    );
    for (const [method, min] of [
      ["qris_v1", 500],
      ["qris_v2", 1000],
      ["va_bri", 12000],
    ]) {
      await top(method, min - 1).expect(400);
      await top(method, 10000001).expect(400);
    }
    await top("va_asing", 10000).expect(400);
    await topUp(2, 500, async (_, b) => ({
      data: {
        ...b,
        invoice_id: randomUUID(),
        currency: "IDR",
        status: "PENDING",
        payable_amount: 501,
        expires_at: new Date(Date.now() + 60000),
      },
    }));
    delete process.env.GATEWAY_API_KEY;
    assert.equal((await me()).body.methods.length, 2);
    await top("qris_v1", 500).expect(503);
    const d = await create(),
      i = await row(d.external_id);
    assert.equal(i.provider, d.id);
    assert.equal(i.payment.qr_string, "fixture");
    assert.equal(i.total, 1250);
    assert.equal(i.expires.toISOString(), d.expires_at);
    const delivery = today();
    await top("va_bri", 1000001).expect(400);
    const va = await create("va_bri", 1000001, { delivery });
    assert.deepEqual(creates.at(-1), {
      key: va.external_id,
      b: {
        external_id: va.external_id,
        order_items: [{ name: "Top up saldo", quantity: 1, price: 1000001 }],
        payment_methods: ["va_bri"],
        customer: { name: "Budi Co", email: auth.email },
        expires_in_minutes: 1440,
        description: "Pembayaran ZetaVNC: Top up saldo",
        fee_bearer: "customer",
        delivery_date: delivery,
        delivery_terms_shown: true,
      },
    });
    assert.equal((await row(va.external_id)).payment.payment_code, "000123");
  });
  await t.test("UNKNOWN memakai UUID dan snapshot semula", async () => {
    timeout = true;
    await top("qris_v2", 2000).expect(502);
    const first = creates.at(-1);
    assert.equal((await row(first.key)).status, "UNKNOWN");
    timeout = false;
    await create("qris_v2", 2000);
    assert.deepEqual(creates.at(-1), first);
    assert.equal((await row(first.key)).status, "PENDING");
  });
  await t.test(
    "webhook rotasi, duplikat, mode, konfirmasi paralel",
    async () => {
      const d = pay(await create()),
        e = event(d);
      for (const bad of [{ age: 301 }, { bad: true }, { empty: true }])
        await hook(e, bad).expect(401);
      for (const type of ["payment.updated", "invoice.created"])
        await hook(event(d, type)).expect(200);
      await hook({ ...e, livemode: true }).expect(200);
      assert.equal((await row(d.external_id)).status, "PENDING");
      await query(
        "update invoices set created=now()-interval '1 minute' where id=$1",
        [d.external_id],
      );
      await Promise.all([
        hook(e).expect(200),
        hook(e).expect(200),
        pollPayments(),
        post("check", { id: d.external_id }).expect((r) =>
          assert.ok([200, 429].includes(r.status)),
        ),
      ]);
      await hook(e).expect(200);
      assert.equal((await row(d.external_id)).status, "PAID");
      assert.deepEqual(
        await query("select amount from wallet_entries where invoice=$1", [
          d.external_id,
        ]),
        [{ amount: "1000" }],
      );
      assert.equal(
        (await query("select * from payment_webhooks where event=$1", [e.id]))
          .length,
        1,
      );
    },
  );
  await t.test(
    "webhook tidak menunggu jaringan dan antrean pulih dari DB",
    async () => {
      const d = pay(await create("qris_v2", 4321));
      const e = event(d);
      const before = global.fetch;
      let requests = 0;
      global.fetch = async (...args) => {
        requests++;
        return before(...args);
      };
      try {
        await hook(e).expect(200);
        await hook(e).expect(200);
        assert.equal(requests, 0);
        assert.equal((await row(d.external_id)).status, "PENDING");
        assert.equal((await row(d.external_id)).webhook_due, e.id);
        await pollPayments();
        assert.equal((await row(d.external_id)).status, "PAID");
        const [delivery] = await query(
          "select outcome,checked_at from payment_webhooks where event=$1",
          [e.id],
        );
        assert.equal(delivery.outcome, "paid");
        assert.ok(delivery.checked_at);
      } finally {
        global.fetch = before;
      }
    },
  );
  await t.test("GET wajib cocok dan berhasil", async () => {
    for (const patch of [
      { status: "pending" },
      { amount: 33 },
      { external_id: randomUUID() },
      { livemode: true },
      { currency: "USD" },
      { paid_at: new Date(Date.now() + 120000).toISOString() },
    ]) {
      const d = await create(),
        e = event(d);
      Object.assign(pay(d), patch);
      await hook(e).expect(200);
      await pollPayments();
      assert.equal((await row(e.data.external_id)).status, "PENDING");
    }
  });
  await t.test(
    "hasil lama tidak menghapus webhook baru dan 429 dijadwalkan ulang",
    async () => {
      const d = await create();
      const e = event(d);
      let calls = 0;
      await reconcile(d.external_id, 2, undefined, undefined, async () => {
        calls++;
        await hook(e).expect(200);
        return Response.json({ ...d, status: "expired" });
      });
      assert.equal(calls, 1);
      assert.equal((await row(d.external_id)).webhook_due, e.id);
      await query(
        "update invoices set created=now()-interval '1 minute' where id=$1",
        [d.external_id],
      );
      pay(d);
      await sleep(1050);
      await pollPayments();
      assert.equal((await row(d.external_id)).status, "PAID");
      assert.equal((await row(d.external_id)).webhook_due, null);
    },
  );
  await t.test(
    "instrumen kosong diambil ulang dan mode salah ditolak",
    async () => {
      let reads = 0;
      const { id } = await topUp(2, 3500, undefined, {
        method: "qris_v2",
        fetchImpl: async (url, opts) => {
          const response = await fake(url, opts);
          if (opts.method === "POST")
            return Response.json({ ...(await response.json()), payment: null });
          reads++;
          return response;
        },
      });
      assert.equal(reads, 1);
      assert.equal((await row(id)).payment.qr_string, "fixture");
      const key = process.env.FINTAR_API_KEY;
      delete process.env.FINTAR_API_KEY;
      try {
        await top("qris_v2", 3000).expect(503);
        assert.deepEqual((await me()).body.methods, []);
      } finally {
        process.env.FINTAR_API_KEY = key;
      }
    },
  );
  await t.test("expired dan failed disusul paid melalui poller", async () => {
    for (const status of ["expired", "failed"]) {
      const d = await create("va_bri", 12000);
      d.status = status;
      await hook(event(d, "payment." + status)).expect(200);
      await pollPayments();
      assert.equal((await row(d.external_id)).status, status.toUpperCase());
      await query(
        "update invoices set created=now()-interval '2 hours',expires=now()-interval '20 minutes',payment_poll_verified_at=now()-interval '19 minutes',payment_poll_attempt_at=null where id=$1",
        [d.external_id],
      );
      pay(d);
      await sleep(1050);
      await pollPayments();
      assert.equal((await row(d.external_id)).status, "PAID");
    }
  });
  await t.test("paket merchant dan akun VA", async () => {
    process.env.FINTAR_FEE_BEARER = "merchant";
    const { body } = await post("purchase", {
      id: 1,
      method: "qris_v2",
    }).expect(200);
    const d = pay(remote.get("payreq_" + body.id));
    await hook(event(d)).expect(200);
    await pollPayments();
    assert.equal((await row(body.id)).status, "PAID");
    assert.equal((await row(body.id)).total, d.net + 250);
    assert.equal(
      (await query("select * from rental_periods where uid=2")).length,
      1,
    );
    await query(
      "insert into account_stock(id,product,secret) values($1,1,'{}')",
      [randomUUID()],
    );
    const order = await post("account-order", {
      product: 1,
      price: 25000,
      requestId: randomUUID(),
      terms: true,
      payment: "qris",
      method: "va_bri",
    }).expect(200);
    assert.equal(
      (await query("select order_id from account_stock"))[0].order_id,
      null,
    );
    await hook(event(pay(remote.get("payreq_" + order.body.invoice)))).expect(
      200,
    );
    await pollPayments();
    assert.equal(
      (await query("select order_id from account_stock"))[0].order_id,
      order.body.id,
    );
  });
});
test("galat permanen dan retry dengan key sama", async () => {
  for (const [status, code, expected] of [
    [403, "verification_required", /verifikasi/],
    [422, "customer_required", /nama/],
    [429, "rate_limited"],
    [503, "upstream_unavailable"],
  ]) {
    const keys = [],
      external_id = randomUUID();
    const result = send(
      "/transactions",
      async (_, opts) => {
        keys.push(opts.headers["Idempotency-Key"]);
        return keys.length === 1
          ? Response.json({ error: { code } }, { status })
          : Response.json({ ok: true });
      },
      { external_id },
    );
    if (expected) await assert.rejects(result, expected);
    else await result;
    assert.deepEqual(
      keys,
      expected ? [external_id] : [external_id, external_id],
    );
  }
});
