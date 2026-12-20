import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { pool, query } from "../backend/src/db.js";
import { pollPayments } from "../backend/src/payment-poller.js";

assert.match(process.env.PGDATABASE, /^zeta_rust_test_\d+_\d+$/);
assert.match(
  process.env.DATABASE_URL,
  new RegExp(
    `^postgresql://[^/@:]+@localhost/${process.env.PGDATABASE}\\?host=/var/run/postgresql$`,
  ),
);

const finder = createServer();
finder.listen(0, "127.0.0.1");
await once(finder, "listening");
const { port } = finder.address();
await new Promise((resolve) => finder.close(resolve));
const base = `http://127.0.0.1:${port}`;
const secret = randomUUID();
const key = "ft_test_fixture";
const service = spawn(process.argv[2], ["check-fintar"], {
  env: {
    ...process.env,
    ZETA_TEST_PORT: port,
    FINTAR_API_KEY: key,
    FINTAR_WEBHOOK_SECRET_TEST: secret,
  },
  stdio: ["ignore", "ignore", "inherit"],
});
const stopped = once(service, "exit");
async function ready() {
  for (let i = 0; i < 100 && service.exitCode === null; i++) {
    try {
      if (
        (
          await fetch(base + "/api/health", {
            signal: AbortSignal.timeout(200),
          })
        ).ok
      )
        return;
    } catch {}
    await delay(50);
  }
  throw new Error("Rust test service did not become ready");
}

const invoice = randomUUID();
const provider = "payreq_fixture";
const makeEvent = (type = "payment.paid", updates = {}) => ({
  id: "evt_" + randomUUID(),
  livemode: false,
  type,
  data: { external_id: invoice, payment_request_id: provider },
  ...updates,
});

async function deliver(
  event,
  {
    age = 0,
    signed = true,
    tamper = false,
    headerId = event.id,
    contentEncoding,
    body,
  } = {},
) {
  const raw = body ?? JSON.stringify(event, null, 2) + "\n";
  const stamp = Math.floor(Date.now() / 1000) - age;
  const sig = createHmac("sha256", secret)
    .update(stamp + ".")
    .update(raw)
    .digest("hex");
  const response = await fetch(base + "/api/fintar/webhook", {
    method: "POST",
    body: raw + (tamper ? " " : ""),
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...(contentEncoding ? { "Content-Encoding": contentEncoding } : {}),
      "Fintar-Event-Id": headerId,
      ...(signed
        ? { "Fintar-Signature-V1": `t=${stamp},v1=${"0".repeat(64)},v1=${sig}` }
        : {}),
    },
    signal: AbortSignal.timeout(5000),
  });
  await response.arrayBuffer();
  return response.status;
}

const originalFetch = globalThis.fetch;
try {
  await ready();
  const [{ id: uid }] = await query(
    "insert into users(name,email) values('Fixture','rust-fintar@example.test') returning id",
  );
  await query(
    `insert into invoices(id,uid,plan,provider,total,status,expires,kind,gateway,method,livemode,fee_bearer)
     values($1,$2,'{"name":"Top up saldo","price":1000}',$3,1250,'PENDING',now()+interval '1 hour',
            'topup','fintar','qris_v2',false,'customer')`,
    [invoice, uid, provider],
  );

  const paid = makeEvent();
  assert.equal(await deliver(paid, { signed: false }), 401);
  assert.equal(await deliver(paid, { age: 301 }), 401);
  assert.equal(await deliver(paid, { tamper: true }), 401);
  assert.equal(await deliver(paid, { headerId: "evt_incorrect" }), 400);
  assert.equal(await deliver(paid, { body: "[" }), 400);
  assert.equal(await deliver(paid, { contentEncoding: "gzip" }), 415);
  assert.equal(await deliver(paid, { body: "x".repeat(103_000) }), 413);
  assert.equal(
    await deliver(makeEvent("payment.paid", { livemode: true })),
    200,
  );
  assert.equal(
    (await query("select count(*) from payment_webhooks"))[0].count,
    "0",
  );

  // The same delivery remains retryable when the durable write fails.
  await query(
    "alter table payment_webhooks rename to payment_webhooks_fixture",
  );
  assert.equal(await deliver(paid), 500);
  await query(
    "alter table payment_webhooks_fixture rename to payment_webhooks",
  );
  assert.deepEqual(
    await Promise.all([deliver(paid), deliver(paid)]),
    [200, 200],
  );

  const expired = makeEvent("payment.expired");
  const failed = makeEvent("payment.failed");
  const ignored = makeEvent("payment.updated");
  const unknown = makeEvent("other.event");
  const mismatched = makeEvent("payment.paid", {
    data: { external_id: invoice, payment_request_id: "payreq_other" },
  });
  for (const event of [expired, failed, ignored, unknown, mismatched])
    assert.equal(await deliver(event), 200);
  const rows = await query("select event, outcome from payment_webhooks");
  assert.deepEqual(
    Object.fromEntries(rows.map(({ event, outcome }) => [event, outcome])),
    {
      [paid.id]: "queued",
      [expired.id]: "superseded",
      [failed.id]: "superseded",
      [ignored.id]: "ignored",
      [unknown.id]: "ignored",
      [mismatched.id]: "unmatched",
    },
  );

  const pending = await query(
    "select status,webhook_due from invoices where id=$1",
    [invoice],
  );
  assert.deepEqual(pending, [{ status: "PENDING", webhook_due: paid.id }]);
  assert.equal(
    (await query("select balance from users where id=$1", [uid]))[0].balance,
    "0",
  );

  process.env.FINTAR_API_KEY = key;
  let requests = 0;
  const requested = [];
  globalThis.fetch = async (url, options) => {
    requested.push([url, options.method]);
    requests++;
    return Response.json({
      id: provider,
      external_id: invoice,
      status: "succeeded",
      currency: "IDR",
      amount: 1250,
      net: 1000,
      fee: 250,
      fee_bearer: "customer",
      payment_method: "qris",
      livemode: false,
      paid_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 3600_000).toISOString(),
    });
  };
  await pollPayments();
  assert.equal(requests, 1);
  assert.deepEqual(requested, [
    [`https://api.fintar.id/v1/transactions/${provider}`, "GET"],
  ]);
  assert.deepEqual(
    await query("select status,webhook_due from invoices where id=$1", [
      invoice,
    ]),
    [{ status: "PAID", webhook_due: null }],
  );
  assert.equal(
    (await query("select balance from users where id=$1", [uid]))[0].balance,
    "1000",
  );
  assert.equal(
    (
      await query("select outcome from payment_webhooks where event=$1", [
        paid.id,
      ])
    )[0].outcome,
    "paid",
  );
  console.log(
    "Rust webhook and Node reconciliation interoperable: one verified credit.",
  );
} finally {
  globalThis.fetch = originalFetch;
  service.kill();
  await stopped;
  await pool.end();
}
