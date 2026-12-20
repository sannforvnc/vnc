import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { promisify } from "node:util";
import { pool, query } from "../backend/src/db.js";

assert.match(process.env.PGDATABASE, /^zeta_rust_test_\d+_\d+$/);
assert.match(
  process.env.DATABASE_URL,
  new RegExp(
    `^postgresql://[^/@:]+@localhost/${process.env.PGDATABASE}\\?host=/var/run/postgresql$`,
  ),
);
const binary = process.argv[2];
const responses = new Map(),
  requests = [];
const fixture = createServer((req, res) => {
  const response = responses.get(req.url);
  if (
    !response ||
    req.method !== "GET" ||
    req.headers.authorization !== "Bearer ft_test_fixture"
  ) {
    res.writeHead(403).end();
    return;
  }
  requests.push(req.url);
  res.writeHead(response.code ?? 200, {
    "Content-Type": "application/json",
    ...response.headers,
  });
  res.end(JSON.stringify(response.body));
});
fixture.listen(0, "127.0.0.1");
await once(fixture, "listening");
const run = () =>
  promisify(execFile)(binary, [
    "check-fintar-poll",
    String(fixture.address().port),
  ]);
const today = new Date();
const expires = new Date(today.getTime() + 3_600_000).toISOString();
const event = () => "evt_" + randomUUID();
const makeOrder = async (
  uid,
  kind,
  plan = {},
  { status = "PENDING", live = false, method = "qris_v2" } = {},
) => {
  const id = randomUUID(),
    provider = "payreq_" + id,
    delivery = event();
  const price = plan.price ?? 1000;
  await query(
    `insert into invoices(id,uid,kind,plan,provider,total,status,expires,gateway,method,livemode,fee_bearer,webhook_due)
     values($1,$2,$3,$4,$5,$6,$7,$8,'fintar',$9,$10,'customer',$11)`,
    [
      id,
      uid,
      kind,
      { price, ...plan },
      provider,
      price + 250,
      status,
      expires,
      method,
      live,
      delivery,
    ],
  );
  await query(
    "insert into payment_webhooks(event,invoice,event_type,livemode,outcome) values($1,$2,'payment.paid',$3,'queued')",
    [delivery, id, live],
  );
  const remote = {
    id: provider,
    external_id: id,
    status: "succeeded",
    livemode: live,
    currency: "IDR",
    amount: price + 250,
    fee: 250,
    net: price,
    fee_bearer: "customer",
    payment_method: method === "qris_v2" ? "qris" : method,
    expires_at: expires,
    paid_at: today.toISOString(),
  };
  const path = "/v1/transactions/" + provider;
  responses.set(path, { body: remote });
  return { id, path, remote, delivery };
};
const invoice = async (o) =>
  (
    await query("select status,webhook_due from invoices where id=$1", [o.id])
  )[0];
const outcome = async (o) =>
  (
    await query("select outcome from payment_webhooks where event=$1", [
      o.delivery,
    ])
  )[0].outcome;
try {
  const [{ id: uid }] = await query(
    "insert into users(name,email) values('Rust','poll-rust@example.test') returning id",
  );
  const topup = await makeOrder(
    uid,
    "topup",
    { price: 2000 },
    { status: "EXPIRED", method: "va_bri" },
  );
  const packageFirst = await makeOrder(uid, "package", {
    name: "Paket awal",
    days: 1,
    slots: 1,
    afk_slots: 0,
  });
  // A renewal follows a confirmed purchase; SQL UPDATE does not promise
  // that RETURNING rows are in the order used to pick the batch.
  await run();
  assert.equal((await invoice(packageFirst)).status, "PAID");
  const packageNext = await makeOrder(uid, "package", {
    name: "Paket lanjut",
    days: 30,
    slots: 3,
    afk_slots: 2,
  });

  const [{ id: product }] = await query(
    "insert into account_products(name,price) values('Fixture',1000) returning id",
  );
  const cloudOrder = randomUUID(),
    refundOrder = randomUUID();
  const cloud = await makeOrder(uid, "cloud_account", { order: cloudOrder });
  const refunded = await makeOrder(uid, "cloud_account", {
    order: refundOrder,
  });
  await query(
    `insert into account_orders(id,uid,product,price,payment,invoice,status)
     values($1,$2,$3,1000,'qris',$4,'pending'),($5,$2,$3,1000,'qris',$6,'pending')`,
    [cloudOrder, uid, product, cloud.id, refundOrder, refunded.id],
  );
  await query(
    "insert into account_stock(id,product,secret) values(gen_random_uuid(),$1,'{}')",
    [product],
  );

  const [{ id: account }] = await query(
    "insert into provider_accounts(provider,label,secret,mask,status,max_instances,budget,regions) values('civo','Fixture','{}','none','active',1,8,array['test']) returning id",
  );
  const [{ id: plan }] = await query(
    "select id from vps_plans where ram_mb=1024 limit 1",
  );
  await query(
    "insert into vps_regions(account,code,name,available) values($1,'test','Test',true)",
    [account],
  );
  await query(
    "insert into vps_images(account,region,image,name,available) values($1,'test','test','Test',true)",
    [account],
  );
  await query("update vps_policy set paused=false,budget=8");
  const vpsOrder = randomUUID(),
    reviewOrder = randomUUID();
  const vps = await makeOrder(uid, "vps", { order: vpsOrder });
  const review = await makeOrder(uid, "vps", { order: reviewOrder });
  await query(
    `insert into vps_orders(id,uid,plan,account,region,image,slug,source,status,price,cost,invoice)
     values($1,$2,$3,$4,'test','test','test','qris','pending',1000,5,$5),
           ($6,$2,$3,$4,'test','test','test','qris','pending',1000,5,$7)`,
    [vpsOrder, uid, plan, account, vps.id, reviewOrder, review.id],
  );

  const mismatch = await makeOrder(uid, "topup");
  const future = await makeOrder(uid, "topup");
  const badMode = await makeOrder(uid, "topup");
  const live = await makeOrder(uid, "topup", {}, { live: true });
  const throttled = await makeOrder(uid, "topup");
  const unmatchedOrder = await makeOrder(uid, "cloud_account", {
    order: randomUUID(),
  });
  mismatch.remote.amount += 1;
  future.remote.paid_at = new Date(today.getTime() + 600_000).toISOString();
  badMode.remote.livemode = true;
  responses.set(throttled.path, {
    code: 429,
    headers: { "Retry-After": "2" },
    body: { error: { request_id: "req_test" } },
  });

  await Promise.all([run(), run()]);
  await run();

  for (const order of [
    topup,
    packageFirst,
    packageNext,
    cloud,
    refunded,
    vps,
    review,
  ]) {
    assert.deepEqual(await invoice(order), {
      status: "PAID",
      webhook_due: null,
    });
    assert.equal(await outcome(order), "paid");
    assert.equal(requests.filter((p) => p === order.path).length, 1);
    assert.equal(
      (
        await query("select count(*) from payments where invoice=$1", [
          order.id,
        ])
      )[0].count,
      "1",
    );
  }
  for (const order of [mismatch, future, badMode, throttled, unmatchedOrder]) {
    assert.deepEqual(await invoice(order), {
      status: "PENDING",
      webhook_due: order.delivery,
    });
    assert.equal(await outcome(order), "retry");
    assert.equal(requests.filter((p) => p === order.path).length, 1);
    assert.equal(
      (
        await query("select count(*) from payments where invoice=$1", [
          order.id,
        ])
      )[0].count,
      "0",
    );
  }
  assert.equal(await outcome(live), "queued");
  assert.ok(!requests.includes(live.path));
  assert.deepEqual(
    await query(
      "select kind,amount from wallet_entries where uid=$1 order by amount desc",
      [uid],
    ),
    [
      { kind: "topup", amount: "2000" },
      { kind: "account_refund", amount: "1000" },
    ],
  );
  assert.equal(
    (await query("select balance from users where id=$1", [uid]))[0].balance,
    "3000",
  );
  assert.deepEqual(
    await query(
      "select slots,afk_slots,extract(epoch from ends-starts)::int seconds from rental_periods where uid=$1 order by starts",
      [uid],
    ),
    [
      { slots: 1, afk_slots: 0, seconds: 86400 },
      { slots: 3, afk_slots: 2, seconds: 30 * 86400 },
    ],
  );
  assert.deepEqual(
    await query(
      "select status from account_orders where uid=$1 order by status",
      [uid],
    ),
    [{ status: "delivered" }, { status: "refunded" }],
  );
  assert.deepEqual(
    await query("select status from vps_orders where uid=$1 order by status", [
      uid,
    ]),
    [{ status: "paid" }, { status: "review" }],
  );
  assert.equal(
    (
      await query(
        "select count(*) from jobs where kind='create' and target=any($1)",
        [[vpsOrder, reviewOrder]],
      )
    )[0].count,
    "1",
  );
  console.log(
    "Rust Fintar settlement: four invoice types, late payment, concurrent polls, and invalid responses verified.",
  );
} finally {
  await new Promise((resolve) => fixture.close(resolve));
  await pool.end();
}
