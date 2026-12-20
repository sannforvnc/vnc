import { confirm, mailbox } from "./mail-fixture.js";
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { civo } from "./src/vps/providers/civo.js";
const schema = "cloud_" + randomBytes(8).toString("hex");
process.env.PGOPTIONS = "-c search_path=" + schema;
process.env.VPS_SECRET_KEY = randomBytes(32).toString("base64");
const { query, pool, tx } = await import("./src/db.js"),
  { sync } = await import("./src/vps/accounts.js"),
  { checkout, refund } = await import("./src/vps/orders.js"),
  { tick } = await import("./src/vps/worker.js"),
  { seal, unseal } = await import("./src/vps/crypto.js");
test("VPS transactions and HTTP provider", async (t) => {
  const token = randomUUID(),
    secret = seal(token, "provider:1");
  assert(!JSON.stringify(secret).includes(token));
  assert.throws(() => unseal(secret, "provider:2"));
  let retry = true,
    quota = 3,
    full = false,
    created = 0,
    servers = [];
  const mock = createServer(async (req, res) => {
    const path = req.url.split("?")[0].slice(4);
    if (req.headers.authorization !== "bearer " + token) {
      res.writeHead(401);
      return res.end(token);
    }
    if (retry) {
      retry = false;
      res.writeHead(429);
      return res.end();
    }
    if (path === "instances" && req.method === "POST") {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const b = JSON.parse(raw);
      created++;
      servers.push({
        id: randomUUID(),
        tags: [b.tags],
        status: "ACTIVE",
        public_ip: "192.0.2.1",
      });
      return res.destroy();
    }
    const data = {
      regions: [
        {
          name: "Test",
          code: "T",
          features: { iaas: true },
          out_of_capacity: full,
        },
      ],
      sizes: [
        {
          name: "small",
          selectable: true,
          ram_mb: 1024,
          disk_gb: 25,
          cpu_cores: 1,
        },
      ],
      networks: [{ default: true, id: "net" }],
      disk_images: [
        {
          state: "available",
          id: "img",
          distribution: "ubuntu",
          version: "24.04",
        },
      ],
      quota: {
        instance_count_limit: quota,
        instance_count_usage: 0,
        cpu_core_limit: 4,
        cpu_core_usage: 0,
        ram_mb_limit: 8000,
        ram_mb_usage: 0,
        disk_gb_limit: 200,
        disk_gb_usage: 0,
      },
      instances: { pages: 1, items: servers },
      "vpc/firewalls": req.method === "POST" ? { id: "fw" } : [],
      "vpc/firewalls/fw/rules": req.method === "POST" ? { id: "rule" } : [],
    };
    res.end(
      JSON.stringify(
        data[path] ?? servers.find((s) => "instances/" + s.id === path) ?? {},
      ),
    );
  });
  await new Promise((r) => mock.listen(0, "127.0.0.1", r));
  const transport = (url, opts) =>
    fetch(
      "http://127.0.0.1:" + mock.address().port + url.pathname + url.search,
      opts,
    );
  const make = () => civo(1, token, transport);
  await query("create schema " + schema);
  t.after(async () => {
    mock.close();
    await query("drop schema " + schema + " cascade");
    await pool.end();
  });
  execFileSync(process.execPath, ["backend/src/setup.js"]);
  await t.test(
    "original VPS prices use 30-day billing without overwriting customized plans",
    async () => {
      const plans = await query(
        "select ram_mb, vcpu, price, unit, active from vps_plans order by ram_mb",
      );
      assert.deepEqual(
        plans.map(({ ram_mb, vcpu, price, unit, active }) => [
          ram_mb,
          vcpu,
          price,
          unit,
          active,
        ]),
        [
          [1024, 1, 5000, "month", false],
          [2048, 1, 6000, "month", false],
          [4096, 2, 7000, "month", false],
          [8192, 4, 8000, "month", false],
          [16384, 4, 10000, "month", false],
          [32768, 8, 15000, "month", false],
        ],
      );
      const migration = readFileSync(
        "database/migrations/023_vps_monthly_prices.sql",
        "utf8",
      );
      await query(
        "update vps_plans set unit='day' where id=1; update vps_plans set price=6001,unit='week' where id=2",
      );
      await query(migration);
      assert.deepEqual(
        await query(
          "select id,price,unit from vps_plans where id in (1,2) order by id",
        ),
        [
          { id: 1, price: 5000, unit: "month" },
          { id: 2, price: 6001, unit: "week" },
        ],
      );
      await query("update vps_plans set price=6000,unit='month' where id=2");
    },
  );
  await assert.rejects(
    civo(2, "wrong", transport).validateCredentials(),
    (e) => e.code === "kredensial" && !e.message.includes(token),
  );
  const [a] = await query(
    `insert into provider_accounts(provider,label,secret,mask,status,max_instances,budget,regions) values('civo','A',$1,'****','active',3,100,'{T}') returning *`,
    [secret],
  );
  await sync(a, make());
  await query(
    `insert into users(name,email,hash,balance,vps_verified) values('test','test','x',6000,true);update vps_policy set paused=false,budget=200;insert into fx_rates(rate,source) values(16000,'fixture');update vps_plans set active=true,unit='day' where id=1;insert into vps_plan_provider_map values(1,1,'small',5.43,'month',null);update vps_regions set visible=true;update vps_images set visible=true`,
  );
  const b = {
    requestId: randomUUID(),
    plan: 1,
    price: 5000,
    region: "T",
    image: "img",
    payment: "wallet",
    terms: true,
  };
  const buy = () => checkout(1, b, null, make);
  for (const sql of [
    "update vps_policy set paused=true",
    "update vps_policy set paused=false,budget=1",
    "update vps_policy set budget=200,margin=300",
  ]) {
    await query(sql);
    await assert.rejects(buy());
  }
  await query("update vps_policy set margin=20");
  quota = 0;
  await assert.rejects(buy(), /Stok/);
  quota = 3;
  full = true;
  await assert.rejects(buy(), /Stok/);
  full = false;
  await query(
    "update vps_plans set unit='month' where id=1;update provider_accounts set auto_catalog=true where id=1;delete from fx_rates",
  );
  await Promise.all([buy(), buy()]);
  assert.equal(
    (await query("select days from vps_orders where id=$1", [b.requestId]))[0]
      .days,
    30,
  );
  await query(
    "update vps_plans set unit='day' where id=1;update provider_accounts set auto_catalog=false where id=1;insert into fx_rates(rate,source) values(16000,'fixture')",
  );
  assert.equal((await query("select balance from users"))[0].balance, "1000");
  await assert.rejects(
    checkout(1, { ...b, requestId: randomUUID() }, null, make),
    /Saldo/,
  );
  for (let i = 0; i < 3; i++) {
    await query("update jobs set due=now()");
    await tick(make);
  }
  assert.equal(created, 1);
  assert.equal(
    (await query("select status from vps_orders"))[0].status,
    "active",
  );
  const { renew } = await import("./src/vps/orders.js");
  const extra = {
    id: b.requestId,
    requestId: randomUUID(),
    price: 5000,
    unit: "day",
  };
  await assert.rejects(renew(1, extra));
  await query(
    "update users set balance=6000;update vps_instances set ready=now()-interval '11 minutes';update provider_accounts set auto_catalog=true where id=1;delete from fx_rates",
  );
  const [before] = await query("select expires from vps_instances");
  await Promise.all([renew(1, extra), renew(1, extra)]);
  assert.equal(
    (await query("select expires from vps_instances"))[0].expires -
      before.expires,
    86400000,
  );
  assert.equal((await query("select balance from users"))[0].balance, "1000");
  await query(
    "update vps_instances set ready=now();update provider_accounts set auto_catalog=false where id=1;insert into fx_rates(rate,source) values(16000,'fixture')",
  );
  servers.push({ id: "orphan", tags: ["zeta-order-untracked"] });
  await query(
    "update jobs set due=now()+interval '2 hours';insert into jobs(kind,target) values('reconcile','1')",
  );
  await tick(make);
  assert.equal((await query("select * from vps_orphans")).length, 1);
  await query("update jobs set due=now() where kind='warranty'");
  await tick(make, async () => false);
  assert.equal(
    (await query("select ssh_reachable from vps_instances"))[0].ssh_reachable,
    false,
  );
  assert.equal(
    (await query("select status from vps_orders"))[0].status,
    "active",
  );
  servers[0].status = "ERROR";
  await query("update jobs set due=now() where kind='warranty'");
  await tick(make);
  assert.equal(
    (await query("select status from vps_orders"))[0].status,
    "refunded",
  );
  await Promise.all([1, 2].map(() => tx((q) => refund(q, b.requestId))));
  assert.equal((await query("select balance from users"))[0].balance, "6000");
  await query("insert into admins(email,hash) values('a','x')");
  await checkout(
    1,
    { ...b, requestId: randomUUID() },
    { aid: 1, days: 1, reason: "demo" },
    make,
  );
  assert.equal(
    (await query("select count(*) n from audit_logs where aid=1"))[0].n,
    "1",
  );
  assert.equal((await query("select balance from users"))[0].balance, "6000");
  assert(
    +(await query("select cost from vps_orders where source='admin_grant'"))[0]
      .cost > 0,
  );
  const { issueInvoice, reconcile } = await import("./src/pay.js");
  const qr = await checkout(
    1,
    { ...b, payment: "qris", requestId: randomUUID() },
    null,
    make,
  );
  const d = {
    order_id: qr.invoice,
    invoice_id: randomUUID(),
    currency: "IDR",
    amount: 5000,
    payable_amount: 5010,
    status: "PENDING",
    expires_at: new Date(Date.now() + 600000).toISOString(),
  };
  await issueInvoice(qr.invoice, qr, async () => ({ data: d }));
  const gateway = async () => ({
    order_id: qr.invoice,
    paid: true,
    status: "PAID",
    data: { ...d, status: "PAID" },
    transaction: {
      amount: 5010,
      paid_at: new Date().toISOString(),
      transaction_id: randomUUID(),
    },
  });
  await assert.rejects(reconcile(qr.invoice, 2, gateway));
  await Promise.all([
    reconcile(qr.invoice, 1, gateway),
    reconcile(qr.invoice, 1, gateway),
  ]);
  assert.equal(
    (
      await query("select * from jobs where kind='create' and target=$1", [
        qr.id,
      ])
    ).length,
    1,
  );
  assert.equal((await query("select balance from users"))[0].balance, "6000");
  await t.test("Fintar QRIS VPS hanya mengantrekan satu aktivasi", async () => {
    await query("update vps_policy set hourly=10");
    process.env.FINTAR_API_KEY = "ft_test_" + randomUUID();
    const original = global.fetch;
    let result;
    try {
      global.fetch = async (url, opts) => {
        if (url.startsWith("http://127.0.0.1:")) return original(url, opts);
        if (url.endsWith("/payment_methods"))
          return Response.json({ data: [{ code: "qris", type: "qr" }] });
        if (opts.body) {
          const body = JSON.parse(opts.body);
          result = {
            id: "payreq_" + body.external_id,
            external_id: body.external_id,
            status: "pending",
            amount: 5250,
            net: 5000,
            fee: 250,
            fee_bearer: "customer",
            currency: "IDR",
            livemode: false,
            payment: { type: "qr", qr_string: "sample" },
            expires_at: new Date(Date.now() + 600000).toISOString(),
          };
        }
        return Response.json(result);
      };
      const order = await checkout(
        1,
        { ...b, payment: "qris", method: "qris_v2", requestId: randomUUID() },
        null,
        make,
      );
      await issueInvoice(order.invoice, order);
      assert.equal(
        (await query("select * from jobs where target=$1", [order.id])).length,
        0,
      );
      Object.assign(result, {
        status: "succeeded",
        paid_at: new Date().toISOString(),
      });
      await reconcile(order.invoice, 1);
      await reconcile(order.invoice, 1);
      assert.equal(
        (
          await query("select * from jobs where target=$1 and kind='create'", [
            order.id,
          ])
        ).length,
        1,
      );
    } finally {
      global.fetch = original;
      delete process.env.FINTAR_API_KEY;
    }
  });
  await t.test(
    "Civo token connects and discovers selectable sizes without inventing prices",
    async () => {
      const { connectCivo, sync } = await import("./src/vps/accounts.js");
      const { allowed } = await import("./src/vps/pricing.js");
      const initial = (
        await query("select count(*)::int n from provider_accounts")
      )[0].n;
      const provider = {
        validateCredentials: async () => ({
          regions: [
            { code: "A", name: "One", available: true },
            { code: "X", name: "Full", available: false },
          ],
          quota: { instance_count: 2, cpu_core: 4, ram_mb: 4096, disk_gb: 50 },
        }),
        listSizes: async () => [
          { slug: "new-size", ram: 1536, cpu: 2, disk: 30 },
        ],
        network: async () => "net",
        listImages: async () => [{ image: "image", name: "Ubuntu" }],
      };
      await assert.rejects(
        connectCivo("bad-token", 1, () => ({
          ...provider,
          validateCredentials: async () => {
            throw Error("invalid");
          },
        })),
      );
      assert.equal(
        (await query("select count(*)::int n from provider_accounts"))[0].n,
        initial,
      );
      const result = await connectCivo(
        "synthetic-valid-token",
        1,
        () => provider,
      );
      const repeat = await connectCivo(
        "synthetic-valid-token",
        1,
        () => provider,
      );
      assert.equal(repeat.id, result.id);
      assert.equal(
        (await query("select count(*)::int n from provider_accounts"))[0].n,
        initial + 1,
      );
      assert.equal(result.sizes, 1);
      assert.equal(result.regions, 1);
      const [a] = await query("select * from provider_accounts where id=$1", [
        result.id,
      ]);
      assert.equal(a.status, "active");
      assert.equal(a.auto_catalog, true);
      assert.deepEqual(a.regions, ["A"]);
      assert(!JSON.stringify(a).includes("synthetic-valid-token"));
      assert.equal(
        (
          await query(
            "select visible from vps_regions where account=$1 and code=$2",
            [a.id, "A"],
          )
        )[0].visible,
        true,
      );
      assert.equal(
        (
          await query("select visible from vps_images where account=$1", [a.id])
        )[0].visible,
        true,
      );
      assert.equal(
        (
          await query(
            "select count(*)::int n from vps_plan_provider_map where account=$1",
            [a.id],
          )
        )[0].n,
        0,
      );
      const policy = { paused: false, margin: 500, budget: 1000, hourly: 5 };
      const offer = {
        auto_catalog: true,
        cost: 5,
        period: "month",
        unit: "month",
        price: 1,
        account: a.id,
        budget: 1000,
        max_instances: 5,
      };
      assert(allowed(offer, policy, { rate: 16000 }, []));
      assert(allowed(offer, policy, null, []));
      assert(!allowed({ ...offer, auto_catalog: false }, policy, null, []));
      assert(
        !allowed(
          { ...offer, auto_catalog: false },
          policy,
          { rate: 16000 },
          [],
        ),
      );
      assert(!allowed(offer, { ...policy, paused: true }, { rate: 16000 }, []));
      assert(!allowed(offer, { ...policy, budget: 0 }, { rate: 16000 }, []));
      assert(!allowed(offer, { ...policy, budget: 0 }, null, []));
      provider.validateCredentials = async () => ({
        regions: [{ code: "B", name: "Two", available: true }],
        quota: { instance_count: 2 },
      });
      await sync(a, provider);
      assert.deepEqual(
        (
          await query("select regions from provider_accounts where id=$1", [
            a.id,
          ])
        )[0].regions,
        ["B"],
      );
      assert.equal(
        (
          await query(
            "select available from vps_regions where account=$1 and code=$2",
            [a.id, "A"],
          )
        )[0].available,
        false,
      );
      assert.equal(
        (
          await query(
            "select available from vps_regions where account=$1 and code=$2",
            [a.id, "B"],
          )
        )[0].available,
        true,
      );
      const { app } = await import("./src/app.js");
      const { default: request } = await import("supertest");
      const catalog = await request(app).get("/api/catalog").expect(200);
      assert(catalog.body.pendingSizes.length > 0);
      assert(
        catalog.body.pendingSizes.every(
          (size) => Object.keys(size).length === 0,
        ),
      );
      for (const option of catalog.body.options)
        for (const field of ["ram_mb", "vcpu", "disk_gb", "ip", "provider"])
          assert(!(field in option));
      assert(!catalog.text.includes("synthetic-valid-token"));
    },
  );
  const { app } = await import("./src/app.js");
  const { default: request } = await import("supertest");
  const pass = randomUUID(),
    auth = { password: pass, name: "Tester" };

  function client(host = "customer.test") {
    const agent = request.agent(app);
    return (path, body, method) => {
      const r = (
        method === "delete"
          ? agent.delete("/api/" + path)
          : path === "me"
            ? agent.get("/api/me")
            : agent.post("/api/" + path)
      )
        .set("Host", host)
        .set("Origin", "http://" + host);
      return body ? r.send(body) : r;
    };
  }
  await t.test(
    "account cooldown persists across requests and increases after repeated failures",
    async () => {
      const { guardedLogin } = await import("./src/edge.js");
      const fail = () => {
        throw Object.assign(Error("denied"), { status: 401 });
      };
      for (let i = 0; i < 5; i++)
        await assert.rejects(guardedLogin("fixture", fail), { status: 401 });
      await assert.rejects(
        guardedLogin("fixture", async () => {}),
        { status: 429 },
      );
      await query(
        "update login_limits set blocked_until=now()-interval '1 minute'",
      );
      await assert.rejects(guardedLogin("fixture", fail), { status: 401 });
      assert(
        (
          await query(
            "select 1 from login_limits where blocked_until>now()+interval '50 seconds'",
          )
        ).length,
      );
    },
  );
  await t.test(
    "TOTP setup, replay protection, one-use recovery and session revocation",
    async () => {
      const { otp } = await import("./src/factors.js");
      const { unseal } = await import("./src/vps/crypto.js");
      assert.equal(otp(Buffer.from("12345678901234567890"), 1), "287082");
      const c = client(),
        creds = { ...auth, email: "factor@example.net" };
      await c("register", creds).expect(200);
      await confirm(c, creds.email);
      const [u] = await query("select id from users where email=$1", [
        creds.email,
      ]);
      const owner = "user:" + u.id;
      await c("factor", { action: "begin", password: pass }).expect(200);
      const [f] = await query("select * from factors where owner=$1", [owner]);
      const code = otp(
        Buffer.from(unseal(f.secret, owner), "base64"),
        Math.floor(Date.now() / 30000),
      );
      const { recovery } = (
        await c("factor", { action: "confirm", code, password: pass }).expect(
          200,
        )
      ).body;
      await c("login", { ...creds, otp: code }).expect(401);
      await c("login", { ...creds, otp: recovery[0] }).expect(200);
      await c("login", { ...creds, otp: recovery[0] }).expect(401);
      await query(
        "update email_codes set created=created-interval '2 minutes' where uid=$1",
        [u.id],
      );
      await c("forgot-password", creds).expect(200);
      const { code: ticket } = await mailbox(creds.email);
      await c("reset-password", {
        ...creds,
        code: ticket,
        password: randomUUID(),
      }).expect(200);
      await c("me").expect(401);
      await c("reset-password", { ...creds, code: ticket }).expect(403);
      await query("delete from notifications where uid=$1", [u.id]);
      await query("delete from users where id=$1", [u.id]);
    },
  );
});
test("other cloud HTTP contracts and AWS SDK commands with synthetic credentials only", async (t) => {
  const { other } = await import("./src/vps/providers/other.js");
  let provider, received;
  const mock = createServer(async (req, res) => {
    let text = "";
    for await (const chunk of req) text += chunk;
    received = JSON.parse(text);
    const key = {
      digitalocean: "droplet",
      vultr: "instance",
      hetzner: "server",
    }[provider];
    const data = { id: 17, status: "running" };
    res.end(JSON.stringify(key ? { [key]: data } : data));
  });
  await new Promise((r) => mock.listen(0, "127.0.0.1", r));
  t.after(() => mock.close());
  const x = {
    tag: "zeta-order-1",
    slug: "test",
    network: "net",
    region: "id",
    image: "12",
    ssh_key_id: "1",
    login_key: "public",
    firewall_id: "34",
    init: "fixture",
    zone: "us-east-1a",
  };
  for (provider of ["digitalocean", "linode", "vultr", "hetzner"]) {
    const p = other({ provider, id: 1 }, "fixture", (u, opt) =>
      fetch(`http://127.0.0.1:${mock.address().port}` + u.pathname, opt),
    );
    assert.equal((await p.createServer(x)).status, "active");
    assert.equal(received.region || received.location, x.region);
    assert.equal(
      received.size || received.plan || received.type || received.server_type,
      x.slug,
    );
    await assert.rejects(p.getCapacity());
  }
  const p = other(
    { provider: "lightsail", regions: ["us-east-1"] },
    "{}",
    (cmd) => cmd.input,
  );
  assert.equal((await p.createServer(x)).bundleId, x.slug);
});
