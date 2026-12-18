import { confirm } from "./mail-fixture.js";
import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID, createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
import argon2 from "argon2";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { WebSocket } from "ws";
const schema = "test_" + randomUUID().replaceAll("-", "");
process.env.PGOPTIONS = "-c search_path=" + schema;
process.env.ADMIN_HOST = "admin.test";
process.env.CALLBACK_SECRET = randomUUID();
delete process.env.GATEWAY_API_KEY;
const { pool, query } = await import("./src/db.js");
const { app } = await import("./src/app.js");
const { purchase, reconcile } = await import("./src/pay.js");
const { pollPayments, startPaymentPolling } =
  await import("./src/payment-poller.js");
const { quota, reserveSession } = await import("./src/runtime.js");
const { inspect } = await import("./src/archive.js");
const pass = randomUUID(),
  auth = { email: "test@example.net", password: pass, name: "Tester" };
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
test("isolated rental workflow", async (t) => {
  await query("create schema " + schema);
  t.after(async () => {
    await query("drop schema " + schema + " cascade");
    await pool.end();
  });
  execFileSync(process.execPath, ["backend/src/setup.js"]);
  const user = client(),
    other = client(),
    admin = client("admin.test");
  await query("insert into admins(email,hash) values($1,$2)", [
    auth.email,
    await argon2.hash(pass),
  ]);
  await t.test("register, login, cookie, origin and roles", async () => {
    await user("register", auth).expect(200);
    await confirm(user, auth.email);
    await user("logout", {}).expect(200);
    await user("me").expect(401);
    await user("login", auth).expect(200);
    await other("register", { ...auth, email: "other@example.net" }).expect(
      200,
    );
    await confirm(other, "other@example.net");
    await admin("login", auth).expect(200);
    await admin("me").expect(200);
    await user("users", { id: 2, suspended: true }).expect(404);
    await user("read", {}).set("Origin", "https://wrong.test").expect(403);
    await admin("packages", {
      name: "Duo",
      price: 5000,
      days: 2,
      slots: 2,
      addon: false,
      active: true,
    }).expect(200);
    assert.equal((await admin("me")).body.packages.length, 6);
  });
  await t.test(
    "Public catalog stays closed and region health exposes only public fields",
    async () => {
      const s = await request(app).get("/api/status").expect(200);
      assert.deepEqual(
        Object.keys(s.body.regions[0]).sort(),
        [
          "id",
          "name",
          "max",
          "used",
          "status",
          "ram",
          "ramUsed",
          "disk",
          "diskUsed",
          "cpu",
          "load",
          "uptime",
          "lag",
          "score",
        ].sort(),
      );
      assert.deepEqual(
        (await request(app).get("/api/catalog").expect(200)).body,
        { plans: [], options: [], pendingSizes: [] },
      );
      await user("cloud/accounts", {}).expect(404);
      await user("cloud/connect-civo", {
        token: "synthetic-token",
        password: pass,
      }).expect(404);
      await admin("cloud/connect-civo", {
        token: "synthetic-token",
        password: "incorrect",
      }).expect(403);
      await user("vps/password", { id: randomUUID() }).expect(403);
      const token = randomUUID();
      process.env.VPS_SECRET_KEY = randomBytes(32).toString("base64");
      const account = {
        label: "Fixtures",
        provider: "civo",
        password: pass,
        token,
        weight: 1,
        max_instances: 2,
        budget: 30,
        regions: "LON1",
        active: false,
      };
      await admin("cloud/accounts", { ...account, password: "invalid" }).expect(
        403,
      );
      const response = await admin("cloud/accounts", account).expect(200);
      assert(!response.text.includes(token));
      const [row] = await query("select * from provider_accounts where id=$1", [
        response.body.id,
      ]);
      assert(!JSON.stringify(row).includes(token));
      assert.equal(row.mask, "****" + token.slice(-4));
      for (let i = 0; i < 10; i++)
        await user("vps/action", { id: randomUUID(), action: "stop" }).expect(
          403,
        );
      await user("vps/action", { id: randomUUID(), action: "stop" }).expect(
        429,
      );
    },
  );
  await t.test(
    "Turnstile gates authentication and checkout before writes; binds hostname and action",
    async () => {
      const { verify, protectedRoutes } = await import("./src/edge.js");
      const beforeProxy = app.get("trust proxy");
      app.set("trust proxy", "loopback");
      process.env.TURNSTILE_SECRET_KEY = "test";
      process.env.TURNSTILE_SITE_KEY = "test";
      try {
        for (const path of protectedRoutes)
          await user(path.slice(1), {})
            .set("X-Forwarded-For", "127.0.0.2")
            .expect(403);
        const req = {
          path: "/login",
          headers: { host: "customer.test" },
          body: { challenge: "test" },
        };
        const send = (action) => async () =>
          Response.json({ success: true, hostname: "customer.test", action });
        await assert.rejects(verify(req, send("register")));
        await verify(req, send("login"));
        assert(!req.body.challenge);
      } finally {
        delete process.env.TURNSTILE_SECRET_KEY;
        delete process.env.TURNSTILE_SITE_KEY;
        app.set("trust proxy", beforeProxy);
      }
    },
  );
  await t.test(
    "operator restricted to support, game history and rollback",
    async () => {
      const operator = client("admin.test"),
        member = { email: "support@example.net", password: pass, role: "help" };
      await admin("roles", { name: "help", permissions: ["support"] }).expect(
        200,
      );
      await admin("admins", member).expect(200);
      await operator("login", member).expect(200);
      assert.deepEqual(Object.keys((await operator("me")).body).sort(), [
        "account",
        "tickets",
      ]);
      await operator("users", { id: 1, suspended: true }).expect(403);
      await operator("cloud/connect-civo", {
        token: "synthetic-token",
        password: pass,
      }).expect(403);
      await operator("games/category", { name: "Sports" }).expect(403);
      await user("support", { question: "Question" }).expect(200);
      await operator("support", { id: 1, answer: "Answer" }).expect(200);
      assert.equal((await user("me")).body.tickets[0].answer, "Answer");
    },
  );
  await t.test(
    "VPN address assignment is admin-only and fails closed without WireGuard",
    async () => {
      await user("users/vpn", { id: 1, ip: "10.77.0.2" }).expect(404);
      await admin("users/vpn", { id: 1, ip: "10.77.0.2" }).expect(400);
      await query("update users set vpn_ip='10.77.0.2' where id=1");
      await assert.rejects(
        query("update users set vpn_ip='10.77.0.2' where id=2"),
        { code: "23505" },
      );
      await admin("users/vpn", { id: 1, ip: "" }).expect(200);
      assert.equal(
        (await query("select vpn_ip from users where id=1"))[0].vpn_ip,
        null,
      );
    },
  );
  await t.test(
    "upload JAR/JAD, malformed archives, privacy, controls",
    async () => {
      const jar = readFileSync("game/Orbit.jar"),
        jad = readFileSync("game/Orbit.jad");
      await user("games")
        .attach("jar", jar, "Orbit.jar")
        .attach("jad", jad, "Orbit.jad")
        .expect(200);
      await user("games")
        .attach("jar", jar.subarray(0, 50), "Orbit.jar")
        .expect(400);
      await user("games")
        .attach("jar", jar, "Orbit.jar")
        .attach("jad", Buffer.from("bad"), "Orbit.jad")
        .expect(400);
      assert.equal((await other("me")).body.games.length, 0);
      await user("control", {
        game: 1,
        config: {
          buttons: [
            {
              label: "OK",
              code: "Enter",
              x: 20,
              y: 30,
              size: 42,
              color: "#3366ff",
              opacity: 0.7,
              round: true,
            },
          ],
          sensitivity: 20,
        },
      }).expect(200);
      await user("login", auth).expect(200);
      assert.equal((await user("me")).body.configs[0].config.sensitivity, 20);
      await other("access", { id: randomUUID() }).expect(403);
      await other("start", { game: 1, profile: "Nokia 240x320" }).expect(409);
    },
  );
  await t.test(
    "ZIP uploads unwrap one private MIDlet and reject converted bundles",
    async () => {
      const bundle = (kind) =>
        execFileSync("python3", [
          "-c",
          `
import sys, zipfile
with zipfile.ZipFile(sys.stdout.buffer, 'w', zipfile.ZIP_DEFLATED) as z:
    z.write('game/Orbit.jar', 'folder/Orbit.jar')
    z.write('game/Orbit.jad', 'folder/Orbit.jad')
    if sys.argv[1] == 'dex':
        z.writestr('folder/pp.jar', b'not a midlet')
        z.writestr('folder/converted.dex', b'synthetic fixture')
    if sys.argv[1] == 'multi':
        z.write('game/Orbit.jar', 'Other.jar')
    if sys.argv[1] == 'path':
        z.writestr('../bad.txt', b'unsafe path')
`,
          kind,
        ]);
      const { body: saved } = await user("games")
        .attach("jar", bundle("valid"), "Orbit.zip")
        .expect(200);
      const [file] = await query(
        "select jar, jad from game_files where version=$1",
        [saved.id],
      );
      assert.deepEqual(file.jar, readFileSync("game/Orbit.jar"));
      assert.equal(file.jad, readFileSync("game/Orbit.jad", "utf8"));
      assert.equal(
        (await other("me")).body.games.some((g) => g.id === saved.game),
        false,
      );
      const renamed = await user("games")
        .field("needs_network", "true")
        .attach("jar", file.jar, "MOD_V3_jar.zip")
        .expect(200);
      const [copy] = await query(
        "select jar, needs_network from game_files f join game_versions v on v.id=f.version join games g on g.id=v.game where f.version=$1",
        [renamed.body.id],
      );
      assert.deepEqual(copy.jar, file.jar);
      assert.equal(copy.needs_network, false);
      const bad = await user("games")
        .attach("jar", bundle("dex"), "Converted.zip")
        .expect(400);
      assert.match(bad.body.error, /DEX\/APK.*J2ME Loader.*JAR MIDlet asli/);
      await user("games").attach("jar", bundle("multi"), "Two.zip").expect(400);
      await user("games")
        .attach("jar", bundle("path"), "Traversal.zip")
        .expect(400);
      await user("games")
        .attach("jar", bundle("valid"), "Orbit.zip")
        .attach("jad", readFileSync("game/Orbit.jad"), "Orbit.jad")
        .expect(400);
    },
  );
  await t.test("version rollback and concurrent permissions", async () => {
    const jar = readFileSync("game/Orbit.jar");
    const { body: v1 } = await admin("games/upload")
      .attach("jar", jar, "Orbit.jar")
      .expect(200);
    const { body: v2 } = await admin("games/upload")
      .field("game", v1.game)
      .attach("jar", jar, "Orbit.jar")
      .expect(200);
    assert.notEqual(v1.id, v2.id);
    const [g] = (await admin("me")).body.games;
    assert.equal(g.current_id, v2.id);
    assert.equal(g.needs_network, false);
    await admin("games/edit", { ...g, needs_network: true }).expect(200);
    assert.equal((await other("me")).body.games[0].needs_network, true);
    await admin("games/edit", { ...g, current_id: v1.id }).expect(200);
    assert.equal((await other("me")).body.games[0].current_id, v1.id);
    await user("games")
      .field("game", v1.game)
      .attach("jar", jar, "Orbit.jar")
      .expect(403);
  });
  await t.test(
    "signed callback, invoice amount, concurrency, renewal and expiry",
    async () => {
      let invoice;
      const send = async (path, { order_id, amount }) => {
        if (amount)
          invoice = {
            order_id,
            amount,
            invoice_id: randomUUID(),
            currency: "IDR",
            payable_amount: amount + 1,
            status: "PENDING",
            expires_at: new Date(Date.now() + 900000).toISOString(),
          };
        return {
          success: true,
          data: invoice,
          paid: invoice.status === "PAID",
          order_id,
          status: invoice.status,
          transaction: {
            transaction_id: invoice.invoice_id,
            paid_at: new Date().toISOString(),
            amount: invoice.payable_amount,
          },
        };
      };
      async function create() {
        const { id } = await purchase(1, 6, send);
        invoice.status = "PAID";
        return id;
      }
      const key = await create();
      await assert.rejects(reconcile(key, 2, send));
      invoice.amount++;
      await assert.rejects(reconcile(key, 1, send));
      invoice.amount--;
      const event = {
          ...invoice,
          event: "payment.paid",
          event_id: randomUUID(),
          transaction_id: invoice.invoice_id,
        },
        stamp = Math.floor(Date.now() / 1000),
        sig = createHmac("sha256", process.env.CALLBACK_SECRET)
          .update(stamp + "." + JSON.stringify(event))
          .digest("hex");
      await user("callback", event).expect(403);
      const old = global.fetch;
      process.env.GATEWAY_API_KEY = randomUUID();
      global.fetch = async () =>
        Response.json(await send("", { order_id: key }));
      try {
        await user("callback", event)
          .set("X-Gateway-Signature", `t=${stamp},v1=${sig}`)
          .expect(200);
      } finally {
        global.fetch = old;
        delete process.env.GATEWAY_API_KEY;
      }
      const [first] = await query(quota, [1]);
      assert.equal(first.quota, 2);
      const next = await create();
      await Promise.all([reconcile(next, 1, send), reconcile(next, 1, send)]);
      assert.equal(
        (await query(quota, [1]))[0].expires - first.expires,
        172800000,
      );
      assert.equal((await query("select * from payments")).length, 2);
      await query("update subscriptions set expires=now()-interval '7 days'");
      assert.equal((await query(quota, [1])).length, 0);
      await reconcile(await create(), 1, send);
      assert.ok((await query(quota, [1]))[0].expires > Date.now() + 172790000);
    },
  );
  await t.test(
    "API key only: background polling activates once and retries late payments",
    async () => {
      const oldFetch = global.fetch;
      const oldKey = process.env.GATEWAY_API_KEY;
      const oldSecret = process.env.CALLBACK_SECRET;
      process.env.GATEWAY_API_KEY = "test-api-key";
      delete process.env.CALLBACK_SECRET;
      const remote = new Map();
      let unavailable = false;
      global.fetch = async (url, options) => {
        assert.equal(options.headers["X-API-Key"], "test-api-key");
        const payload = JSON.parse(options.body);
        if (url.endsWith("/create-qris")) {
          const invoice = {
            order_id: payload.order_id,
            amount: payload.amount,
            invoice_id: randomUUID(),
            currency: "IDR",
            payable_amount: payload.amount,
            status: "PENDING",
            expires_at: new Date(Date.now() + 900000).toISOString(),
          };
          remote.set(payload.order_id, invoice);
          return Response.json({ success: true, data: invoice });
        }
        assert.ok(url.endsWith("/check-payment"));
        if (unavailable) throw new Error("offline");
        const invoice = remote.get(payload.order_id);
        if (!invoice) return Response.json({ success: false }, { status: 404 });
        return Response.json({
          success: true,
          order_id: invoice.order_id,
          status: invoice.status,
          paid: invoice.status === "PAID",
          data: invoice,
          transaction: {
            transaction_id: invoice.invoice_id,
            amount: invoice.payable_amount,
            paid_at: new Date().toISOString(),
          },
        });
      };
      let stop;
      try {
        const created = await other("purchase", { id: 1 }).expect(200);
        const key = created.body.id;
        await query(
          "update invoices set created=now()-interval '10 seconds' where id=$1",
          [key],
        );
        remote.get(key).status = "PAID";
        stop = startPaymentPolling({ intervalMs: 25 });
        let subscription;
        for (let i = 0; i < 50; i++) {
          [subscription] = await query(
            "select * from subscriptions where uid=2",
          );
          if (subscription) break;
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        assert.ok(
          subscription,
          "background scheduler must activate the subscription without callback or browser check",
        );
        stop();
        stop = null;
        await Promise.all([pollPayments(), reconcile(key, 2)]);
        assert.equal(
          (
            await query(
              "select count(*)::int as count from payments where invoice=$1",
              [key],
            )
          )[0].count,
          1,
        );
        assert.equal(
          (
            await query("select expires from subscriptions where uid=2")
          )[0].expires.getTime(),
          subscription.expires.getTime(),
        );

        const late = (await other("purchase", { id: 1 }).expect(200)).body.id;
        const data = remote.get(late);
        data.status = "EXPIRED";
        data.expires_at = new Date(Date.now() - 60_000).toISOString();
        await query(
          "update invoices set created=now()-interval '16 minutes', expires=$2 where id=$1",
          [late, data.expires_at],
        );
        await pollPayments();
        let [row] = await query("select * from invoices where id=$1", [late]);
        assert.equal(row.status, "EXPIRED");
        assert.ok(row.payment_poll_verified_at);
        // A failed attempt after the grace window must not suppress the next retry.
        await query(
          "update invoices set expires=now()-interval '20 minutes', payment_poll_attempt_at=now()-interval '1 minute', payment_poll_verified_at=now()-interval '11 minutes' where id=$1",
          [late],
        );
        unavailable = true;
        await pollPayments();
        [row] = await query("select * from invoices where id=$1", [late]);
        assert.equal(row.status, "EXPIRED");
        unavailable = false;
        data.status = "PAID";
        await query(
          "update invoices set payment_poll_attempt_at=now()-interval '1 minute' where id=$1",
          [late],
        );
        await pollPayments();
        [row] = await query("select * from invoices where id=$1", [late]);
        assert.equal(row.status, "PAID");
        assert.equal(
          (
            await query(
              "select count(*)::int as count from payments where invoice=$1",
              [late],
            )
          )[0].count,
          1,
        );
        // More than one batch, including orders older than the former 24-hour limit.
        const keys = [];
        const plan = (await query("select * from packages where id=1"))[0];
        for (let i = 0; i < 22; i++) {
          const order = randomUUID(),
            provider = randomUUID();
          const entry = {
            order_id: order,
            amount: plan.price,
            invoice_id: provider,
            currency: "IDR",
            payable_amount: plan.price,
            status: i < 20 ? "PENDING" : "PAID",
            expires_at: new Date(Date.now() + 900000).toISOString(),
          };
          remote.set(order, entry);
          keys.push(order);
          await query(
            "insert into invoices(id,uid,pid,plan,provider,total,status,created) values($1,2,1,$2,$3,$4,'PENDING',now()-interval '2 days'+$5*interval '1 second')",
            [order, plan, provider, plan.price, i],
          );
        }
        await pollPayments();
        assert.equal(
          (
            await query(
              "select count(*)::int n from invoices where id=any($1::uuid[]) and payment_poll_attempt_at is not null",
              [keys],
            )
          )[0].n,
          20,
        );
        await pollPayments();
        assert.equal(
          (
            await query(
              "select count(*)::int n from invoices where id=any($1::uuid[]) and payment_poll_attempt_at is not null",
              [keys],
            )
          )[0].n,
          22,
        );
        assert.equal(
          (
            await query(
              "select count(*)::int n from payments where invoice=any($1::uuid[])",
              [keys],
            )
          )[0].n,
          2,
        );
      } finally {
        stop?.();
        global.fetch = oldFetch;
        if (oldKey === undefined) delete process.env.GATEWAY_API_KEY;
        else process.env.GATEWAY_API_KEY = oldKey;
        if (oldSecret === undefined) delete process.env.CALLBACK_SECRET;
        else process.env.CALLBACK_SECRET = oldSecret;
      }
    },
  );
  await t.test(
    "wallet permissions, confirmed top up and concurrent purchases",
    async () => {
      const operator = client("admin.test");
      await operator("login", {
        email: "support@example.net",
        password: pass,
      }).expect(200);
      const credit = {
        id: 1,
        amount: "7000",
        note: "Pengujian saldo",
        requestId: randomUUID(),
      };
      await user("wallet/credit", credit).expect(404);
      await operator("wallet/credit", credit).expect(403);
      await admin("wallet/credit", { ...credit, amount: "-1" }).expect(400);
      await admin("wallet/credit", credit).expect(200);
      await admin("wallet/credit", credit).expect(200);
      await admin("wallet/credit", { ...credit, amount: "7001" }).expect(409);
      assert.equal((await user("me")).body.wallet.balance, "7000");
      assert.equal((await other("me")).body.wallet.entries.length, 0);
      const big = await admin("wallet/credit", {
        id: 2,
        amount: "9007199254740993",
        note: "Presisi IDR",
        requestId: randomUUID(),
      }).expect(200);
      assert.equal(big.body.balance_after, "9007199254740993");
      const oldFetch = global.fetch;
      let invoiceId,
        mismatch = true,
        paid = false;
      process.env.GATEWAY_API_KEY = "synthetic-wallet";
      global.fetch = async (url, options) => {
        assert.equal(options.headers["X-API-Key"], "synthetic-wallet");
        const payload = JSON.parse(options.body);
        if (url.endsWith("/create-qris")) {
          assert.equal(payload.amount, 3000);
          invoiceId = payload.order_id;
        }
        const data = {
          order_id: invoiceId,
          invoice_id: "537b2813-d8ab-44b1-b934-25d39c41eed0",
          currency: "IDR",
          amount: 3000,
          payable_amount: 3002,
          status: paid ? "PAID" : "PENDING",
          expires_at: new Date(Date.now() + 600000).toISOString(),
        };
        return Response.json({
          success: true,
          order_id: invoiceId,
          paid,
          status: data.status,
          data,
          transaction: {
            transaction_id: "synthetic-topup",
            amount: mismatch ? 3000 : 3002,
            paid_at: new Date().toISOString(),
          },
        });
      };
      try {
        await user("wallet/topup", { amount: 10000001 }).expect(400);
        const response = await user("wallet/topup", { amount: "3000" }).expect(
          200,
        );
        assert.equal(response.body.id, invoiceId);
        await other("check", { id: invoiceId }).expect(403);
        await user("check", { id: invoiceId }).expect(200);
        assert.equal((await user("me")).body.wallet.balance, "7000");
        paid = true;
        await user("check", { id: invoiceId }).expect(403);
        assert.equal((await user("me")).body.wallet.balance, "7000");
        mismatch = false;
        await Promise.all([reconcile(invoiceId, 1), reconcile(invoiceId, 1)]);
        assert.equal((await user("me")).body.wallet.balance, "10000");
      } finally {
        global.fetch = oldFetch;
        delete process.env.GATEWAY_API_KEY;
      }
      await user("wallet/buy", {
        id: 2,
        price: 1,
        requestId: randomUUID(),
      }).expect(409);
      const buy = { id: 2, price: 8000, requestId: randomUUID() };
      const expiry = (
        await query("select expires from subscriptions where uid=1")
      )[0].expires;
      const results = await Promise.all([
        user("wallet/buy", buy),
        user("wallet/buy", { ...buy, requestId: randomUUID() }),
      ]);
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
      const successful = results.find((r) => r.ok);
      await user("wallet/buy", {
        ...buy,
        requestId: successful.body.id,
      }).expect(200);
      const me = (await user("me")).body;
      assert.equal(me.wallet.balance, "2000");
      assert.equal(me.wallet.entries.length, 3);
      assert.equal(
        (await query("select expires from subscriptions where uid=1"))[0]
          .expires - expiry,
        3 * 86400000,
      );
    },
  );
  await t.test(
    "public templates enforce catalog ownership, profile and quota",
    async () => {
      const [game] = (await admin("me")).body.games;
      const { body: privateUpload } = await other("games")
        .attach("jar", readFileSync("game/Orbit.jar"), "Orbit.jar")
        .attach("jad", readFileSync("game/Orbit.jad"), "Orbit.jad")
        .expect(200);
      const configure = { ...game, template_profile: "Sony Ericsson 176x220" };
      assert.equal(game.template_profile, "Generic MIDP 2.0");
      await admin("games/edit", configure).expect(200);
      await admin("games/edit", {
        ...configure,
        template_profile: "Bogus",
      }).expect(409);
      await admin("games/edit", {
        ...configure,
        current_id: privateUpload.id,
      }).expect(409);
      const cust = (await other("me")).body;
      assert.equal(
        cust.games.find((g) => g.id === game.id).template_profile,
        configure.template_profile,
      );
      assert.equal(
        (await user("me")).body.games.some((g) => g.id === privateUpload.game),
        false,
      );

      await client()("start/template", { game: game.id }).expect(401);
      await query("delete from subscriptions where uid=2");
      await other("start/template", { game: game.id }).expect(409);
      await query(
        "insert into subscriptions(uid,expires,slots,name) values(2,now()+interval '1 day',1,'Template test')",
      );
      await other("start/template", { game: privateUpload.game }).expect(409);
      await admin("games/edit", { ...configure, active: false }).expect(200);
      await other("start/template", { game: game.id }).expect(409);
      await admin("games/edit", configure).expect(200);
      await assert.rejects(
        reserveSession(1, privateUpload.game, configure.template_profile),
        { status: 409 },
      );

      const session = await reserveSession(2, game.id, "Nokia 240x320", null, {
        template: true,
      });
      assert.equal(session.version, game.current_id);
      assert.equal(session.profile, configure.template_profile);
      assert.deepEqual([session.width, session.height], [176, 220]);
      assert.equal((await other("me")).body.sub.used, 1);
      await other("start/template", { game: game.id }).expect(409);
      await other("start", {
        game: privateUpload.game,
        profile: configure.template_profile,
      }).expect(409);
      await query(
        "update emulator_instances set ended=now(),state='Stopped' where id=$1",
        [session.id],
      );

      await other("start/template", {
        game: game.id,
        profile: "Tidak ada",
      }).expect(409);
      await other("start/template", {
        game: privateUpload.game,
        profile: "Nokia 176x208",
      }).expect(409);
      const override = await reserveSession(2, game.id, null, null, {
        template: true,
        templateProfile: "Landscape 320x240",
      });
      assert.deepEqual(
        [override.profile, override.width, override.height],
        ["Landscape 320x240", 320, 240],
      );
      await query(
        "update emulator_instances set ended=now(),state='Error' where id=$1",
        [override.id],
      );
      const retried = await reserveSession(
        2,
        null,
        "Nokia 176x208",
        override.id,
      );
      assert.equal(retried.id, override.id);
      assert.equal(retried.version, override.version);
      assert.deepEqual(
        [retried.profile, retried.width, retried.height],
        ["Nokia 176x208", 176, 208],
      );
      await query(
        "update emulator_instances set ended=now(),state='Stopped' where id=$1",
        [override.id],
      );
      await other("vpn/profile", { id: override.id }).expect(403);
      await user("vpn/profile", { id: override.id }).expect(403);

      const uploadedSession = await reserveSession(
        2,
        privateUpload.game,
        "Nokia 176x208",
      );
      assert.equal(uploadedSession.uid, 2);
      assert.equal(uploadedSession.version, privateUpload.id);
      assert.equal(uploadedSession.profile, "Nokia 176x208");
      await query(
        "update emulator_instances set ended=now(),state='Stopped' where id=$1",
        [uploadedSession.id],
      );
    },
  );

  await t.test(
    "free session ownership and global capacity are enforced without charging",
    async () => {
      const profile = "Nokia 240x320";
      const { id: game } = (
        await query(
          "select id from games where owner is null and active limit 1",
        )
      )[0];
      const operator = client("admin.test");
      await operator("login", {
        email: "support@example.net",
        password: pass,
      }).expect(200);
      await operator("instances", { customer: null, game, profile }).expect(
        403,
      );
      await user("instances", { customer: null, game, profile }).expect(404);
      await query("delete from subscriptions where uid=2");
      await assert.rejects(reserveSession(2, game, profile), { status: 409 });
      const assigned = await reserveSession(2, game, profile, null, {
        creator: 1,
      });
      const own = await reserveSession(null, game, profile, null, {
        creator: 1,
        adminOwner: 1,
      });
      assert.equal(assigned.uid, 2);
      assert.equal(own.uid, null);
      assert.equal(own.admin_owner, 1);
      assert.equal(
        (await user("me")).body.runs.some((r) => r.id === assigned.id),
        false,
      );
      assert.equal(
        (await other("me")).body.runs.some((r) => r.id === assigned.id),
        true,
      );
      await user("access", { id: own.id }).expect(403);
      await query(
        "update emulator_instances set ended=now(),state='Stopped' where id=$1",
        [assigned.id],
      );
      await assert.rejects(reserveSession(1, null, null, assigned.id), {
        status: 409,
      });
      assert.equal(
        (await reserveSession(2, null, null, assigned.id)).id,
        assigned.id,
      );
      const max = process.env.MAX_INSTANCES;
      process.env.MAX_INSTANCES = "2";
      try {
        await assert.rejects(
          reserveSession(null, game, profile, null, {
            creator: 1,
            adminOwner: 1,
          }),
          { status: 503 },
        );
      } finally {
        if (max === undefined) delete process.env.MAX_INSTANCES;
        else process.env.MAX_INSTANCES = max;
      }
      assert.equal((await other("me")).body.wallet.balance, "9007199254740993");
    },
  );
  await t.test(
    "superadmin deletes only the targeted session and can retry Docker cleanup",
    async () => {
      const path = process.env.PATH;
      const dir = mkdtempSync(join(tmpdir(), "zeta-delete-"));
      const log = join(dir, "calls");
      try {
        writeFileSync(
          join(dir, "docker"),
          `#!/bin/sh
printf '%s\n' "$*" >> "${log}"
if [ "$1" = volume ]; then
  if [ ! -f "${dir}/retry" ]; then touch "${dir}/retry"; echo 'volume is in use' >&2; exit 1; fi
  echo 'no such volume' >&2; exit 1
fi
echo 'No such container' >&2
exit 1
`,
          { mode: 0o700 },
        );
        process.env.PATH = dir + ":" + path;
        const [session, keep] = await query(
          "select id from emulator_instances where ended is null and state='Starting' order by uid nulls last",
        );
        await user("instances/delete", { id: session.id }).expect(404);
        const operator = client("admin.test");
        await operator("login", {
          email: "support@example.net",
          password: pass,
        }).expect(200);
        await operator("instances/delete", { id: session.id }).expect(403);
        await admin("instances/delete", { id: randomUUID() }).expect(404);
        await admin("instances/delete", { id: session.id }).expect(409);
        await query(
          "update emulator_instances set state='Online',recover=true where id=$1",
          [session.id],
        );
        await query("insert into saves(instance,data) values($1,$2)", [
          session.id,
          Buffer.from("save"),
        ]);
        await query("insert into resource_usage(instance) values($1)", [
          session.id,
        ]);
        await query("insert into vnc_connections(instance) values($1)", [
          session.id,
        ]);

        await admin("instances/delete", { id: session.id }).expect(503);
        const [retry] = await query(
          "select state,ended,recover from emulator_instances where id=$1",
          [session.id],
        );
        assert.equal(retry.state, "Error");
        assert.ok(retry.ended);
        assert.equal(retry.recover, false);
        assert.equal(
          (
            await query("select instance from saves where instance=$1", [
              session.id,
            ])
          ).length,
          1,
        );

        await admin("instances/delete", { id: session.id }).expect(200);
        await admin("instances/delete", { id: session.id }).expect(404);
        for (const table of ["saves", "resource_usage", "vnc_connections"])
          assert.equal(
            (
              await query(
                "select instance from " + table + " where instance=$1",
                [session.id],
              )
            ).length,
            0,
          );
        const rows = await query(
          "select id from emulator_instances where id in ($1,$2)",
          [session.id, keep.id],
        );
        assert.deepEqual(rows, [keep]);
        assert.deepEqual(readFileSync(log, "utf8").trim().split("\n"), [
          "rm -f zeta-" + session.id,
          "volume rm zeta-" + session.id,
          "rm -f zeta-" + session.id,
          "volume rm zeta-" + session.id,
        ]);
      } finally {
        process.env.PATH = path;
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );
  await t.test(
    "region enrollment gates remote placement and keeps ownership checks",
    async () => {
      const { upgradeWorkers, remoteSpawn, regionHealth } =
        await import("./src/regions.js");
      const { sendBytes, decodeBytes, binaryVersion } =
        await import("./src/worker-wire.js");
      const { workerAllows } = await import("./src/docker-command.js");
      await user("regions", { name: "Palsu", capacity: 1 }).expect(404);
      const operator = client("admin.test");
      await operator("login", {
        email: "support@example.net",
        password: pass,
      }).expect(200);
      await operator("regions", { name: "Operator", capacity: 1 }).expect(403);
      const { body: region } = await admin("regions", {
        name: "VPS uji",
        capacity: 1,
      }).expect(200);
      const { body: pending } = await user("me").expect(200);
      assert.deepEqual(pending.regions, []);
      const [game] = await query(
        "select id from games where owner is null and active order by id limit 1",
      );
      const body = {
        customer: null,
        game: game.id,
        profile: "Generic MIDP 2.0",
        region: region.id,
      };
      await admin("instances", body).expect(503);
      const server = app.listen(0, "127.0.0.1");
      upgradeWorkers(server);
      await once(server, "listening");
      const key = randomBytes(32).toString("hex");
      const connect = (key, invite) =>
        new WebSocket(
          "ws://127.0.0.1:" + server.address().port + "/api/region-worker",
          {
            headers: {
              Authorization: "Bearer " + key,
              "X-Zeta-Region": region.id,
              "X-Zeta-Invite": invite,
            },
          },
        );
      let worker, runId;
      const oldMode = process.env.GAME_NETWORK;
      try {
        process.env.GAME_NETWORK = "restricted";
        await query("update games set needs_network=true where id=$1", [
          game.id,
        ]);
        const invalid = connect(key, "x");
        await assert.rejects(once(invalid, "open"));
        worker = connect(key, region.token);
        await once(worker, "open");
        const validCommands = [];
        // Stub the worker's child process, not the controller's session lifecycle.
        worker.on("message", (payload) => {
          const [type, id, args] = JSON.parse(payload);
          if (type !== "open") return;
          if (!workerAllows(args))
            return worker.send(JSON.stringify(["close", id, 1]));
          validCommands.push(args);
          if (args[0] === "run") runId = id;
          if (args[0] !== "run") worker.send(JSON.stringify(["close", id, 0]));
        });
        worker.send(
          JSON.stringify(["status", 2 * 1024 ** 3, "DigitalOcean sgp1"]),
        );
        for (let i = 0; i < 20; i++) {
          if ((await user("me")).body.regions.length) break;
          await new Promise((r) => setTimeout(r, 10));
        }
        const { body: available } = await user("me").expect(200);
        assert.deepEqual(available.regions, [
          {
            id: region.id,
            name: "VPS uji",
            detected_location: "DigitalOcean sgp1",
          },
        ]);
        assert.equal(
          workerAllows(["run", "--privileged", "alpine", "sh"]),
          false,
        );
        assert.equal(
          workerAllows(["exec", "zeta-" + randomUUID(), "sh"]),
          false,
        );
        const { body: started } = await admin("instances", body).expect(200);
        await admin("instances", body).expect(503);
        await user("access", { id: started.id }).expect(403);
        await admin("access", { id: started.id }).expect(200);
        assert.equal(validCommands.find((a) => a[0] === "run")[5], "none");
        worker.send(
          JSON.stringify([
            "stderr",
            runId,
            Buffer.from("UnknownHostException: private.example").toString(
              "base64",
            ),
          ]),
        );
        await admin("stop", { id: started.id }).expect(200);
        worker.send(
          JSON.stringify(["status", 2 * 1024 ** 3, "DigitalOcean sgp1", true]),
        );
        await admin("instances/restart", { id: started.id }).expect(200);
        assert.equal(
          validCommands.findLast((a) => a[0] === "run")[5],
          "zeta-game",
        );
        worker.send(
          JSON.stringify([
            "stderr",
            runId,
            Buffer.from("SocketException: private.example").toString("base64"),
          ]),
        );
        const result = (await admin("me")).body.runs.find(
          (r) => r.id === started.id,
        );
        assert.match(result.diagnosis, /tidak bisa menjangkau/);
        assert.doesNotMatch(result.diagnosis, /private.example/);
        await admin("instances/delete", { id: started.id }).expect(200);
        assert.equal(validCommands.filter((a) => a[0] === "run").length, 2);
        assert.deepEqual(validCommands.at(-1), [
          "volume",
          "rm",
          "zeta-" + started.id,
        ]);
        const negotiated = once(worker, "message");
        worker.send(
          JSON.stringify([
            "status",
            2 * 1024 ** 3,
            "DigitalOcean sgp1",
            false,
            {},
            binaryVersion,
            true,
          ]),
        );
        assert.deepEqual(JSON.parse((await negotiated)[0]), [
          "binary",
          binaryVersion,
        ]);
        assert.equal(regionHealth(region.id).network, "blocked");
        worker.removeAllListeners("message");
        const relay = remoteSpawn(region.id, [
          "exec",
          "-i",
          "zeta-" + started.id,
          "socat",
          "-",
          "TCP:127.0.0.1:5900",
        ]);
        const [open] = await once(worker, "message");
        const [, ref] = JSON.parse(open);
        const jpg = randomBytes(65537);
        const received = [];
        const echoed = new Promise((resolve, reject) => {
          worker.on("message", (data, binary) => {
            try {
              assert(binary);
              const frame = decodeBytes(data);
              assert.equal(frame.id, ref);
              assert.equal(frame.type, "stdin");
              received.push(frame.data);
              sendBytes(worker, "stdout", ref, frame.data, true);
              if (received.length === 3)
                worker.send(JSON.stringify(["close", ref, 0]));
            } catch (e) {
              reject(e);
            }
          });
          relay.stdout.on("data", (data) => resolve(data));
        });
        const output = [];
        relay.stdout.on("data", (bytes) => output.push(bytes));
        const completed = once(relay, "close");
        relay.stdin.write(jpg);
        await echoed;
        assert.deepEqual(await completed, [0]);
        assert.deepEqual(Buffer.concat(received), jpg);
        assert.deepEqual(Buffer.concat(output), jpg);
        worker.close();
        await once(worker, "close");
        const replay = connect(randomBytes(32).toString("hex"), region.token);
        await assert.rejects(once(replay, "open"));
      } finally {
        if (oldMode === undefined) delete process.env.GAME_NETWORK;
        else process.env.GAME_NETWORK = oldMode;
        await query("update games set needs_network=false where id=$1", [
          game.id,
        ]);
        worker?.terminate();
        await new Promise((done) => server.close(done));
      }
    },
  );
  await t.test(
    "starter games are seeded once without replacing existing games",
    async () => {
      const { seedStarterCatalog } = await import("./src/starter-catalog.js");
      const catalog = JSON.parse(
        readFileSync("game/starter/catalog.json", "utf8"),
      );
      const [first, second, third] = catalog;
      const { body: prior } = await admin("games/upload")
        .attach("jar", "game/starter/" + first.jar.file)
        .expect(200);
      const { body: custom } = await admin("games/upload")
        .attach("jar", "game/Orbit.jar")
        .expect(200);
      const { body: personal } = await user("games")
        .attach("jar", "game/starter/" + third.jar.file)
        .expect(200);
      await query(
        "update games set name='Admin original',active=false where id=$1",
        [prior.game],
      );
      await query("update games set name=$2,active=false where id=$1", [
        custom.game,
        second.title.toUpperCase(),
      ]);
      const results = await Promise.all([
        seedStarterCatalog(),
        seedStarterCatalog(),
      ]);
      assert.deepEqual(
        results.map((r) => r.added).sort((a, b) => a - b),
        [0, catalog.length - 2],
      );
      const customerCatalog = (await user("me").expect(200)).body.games;
      assert.ok(
        customerCatalog.some((g) => g.id === personal.game && g.owner !== null),
      );
      for (const entry of catalog.slice(2)) {
        const publicGame = customerCatalog.find(
          (g) => g.owner === null && g.name === entry.title,
        );
        assert.equal(publicGame.sha, entry.jar.sha256);
        assert.equal(publicGame.template_profile, "Generic MIDP 2.0");
        assert.equal(publicGame.jad, true);
      }
      const imported = customerCatalog.find(
        (g) => g.owner === null && g.name === third.title,
      );
      await query(
        "update games set name='Pilihan admin',active=false where id=$1",
        [imported.id],
      );
      assert.equal((await seedStarterCatalog()).added, 0);
      const [unchanged] = await query(
        "select name,active,current_id from games where id=$1",
        [imported.id],
      );
      assert.deepEqual(unchanged, {
        name: "Pilihan admin",
        active: false,
        current_id: imported.current_id,
      });
      const [legacy] = await query(
        "select name,active,current_id from games where id=$1",
        [prior.game],
      );
      assert.deepEqual(legacy, {
        name: "Admin original",
        active: false,
        current_id: prior.id,
      });
    },
  );
  await t.test(
    "public session lifecycle: grant, revoke, stop, restart, suspension and expiry",
    async (t) => {
      const { connect } = await import("node:net");
      const { sweep } = await import("./src/runtime.js");
      const dir = mkdtempSync(join(tmpdir(), "viewer-"));
      const original = process.env;
      process.env = {
        ...original,
        PATH: dir + ":" + original.PATH,
        VNC_EXTERNAL_MODE: "public",
        VNC_PUBLIC_HOST: "viewer.example.org",
        VNC_PUBLIC_BIND: "127.0.0.1",
        VNC_PUBLIC_PORT_START: "35200",
        VNC_PUBLIC_PORT_END: "35299",
      };
      writeFileSync(
        join(dir, "docker"),
        `#!/bin/sh
case "$1" in
run) echo $$ > "${dir}/$4"; cat >/dev/null; exec sleep 45;;
rm) kill "$(cat "${dir}/$3")" || :;;
exec) if [ "$2" = -i ]; then printf 'RFB 003.008\\n'; cat >/dev/null; fi;;
esac\n`,
        { mode: 0o755 },
      );
      t.after(() => {
        process.env = original;
        rmSync(dir, { recursive: true, force: true });
      });
      await query(
        "insert into subscriptions(uid,expires,slots,name) values(2,now()+interval '1 day',1,'Test') on conflict(uid) do update set expires=excluded.expires,slots=1",
      );
      const [game] = await query(
        "select id from games where owner is null and active limit 1",
      );
      const {
        body: { id },
      } = await other("start", {
        game: game.id,
        profile: "Generic MIDP 2.0",
      }).expect(200);
      const details = async () =>
        (await other("access", { id }).expect(200)).body;
      const grant = async () =>
        (await other("vnc/allow-ip", { id }).expect(200)).body.allowedIps[0].id;
      async function view(port) {
        const s = connect(port, "127.0.0.1");
        s.setTimeout(3000, () => s.destroy(Error("timeout")));
        const [banner] = await once(s, "data");
        assert.match(banner.toString(), /^RFB/);
        return s;
      }
      async function disconnected(s, action) {
        const closed = once(s, "close");
        await action();
        await closed;
      }
      const first = await details();
      assert.equal(first.external.ipAllowed, false);
      await user("vnc/allow-ip", { id }).expect(403);
      await other("vpn/profile", { id }).expect(410);
      await user("sessions/" + id + "/type", { text: "x" }).expect(403);
      await other("sessions/" + id + "/type", { text: "x".repeat(201) }).expect(
        400,
      );
      const granted = await grant();
      const port = first.external.port;
      await disconnected(await view(port), () =>
        other("vnc/ip/" + granted, null, "delete").expect(200),
      );
      await grant();
      await disconnected(await view(port), () =>
        other("session", { id, action: "stop" }).expect(200),
      );
      await assert.rejects(once(connect(port, "127.0.0.1"), "connect"), {
        code: "ECONNREFUSED",
      });
      await other("session", { id, action: "restart" }).expect(200);
      const next = await details();
      assert.notEqual(next.password, first.password);
      assert.notEqual(next.external.port, port);
      assert.equal(next.external.ipAllowed, false);
      await grant();
      await disconnected(await view(next.external.port), async () => {
        await query("update subscriptions set expires=now() where uid=2");
        await sweep();
      });
      await assert.rejects(
        once(connect(next.external.port, "127.0.0.1"), "connect"),
        { code: "ECONNREFUSED" },
      );
      await query(
        "update subscriptions set expires=now()+interval '1 day' where uid=2",
      );
      await other("session", { id, action: "restart" }).expect(200);
      const last = await details();
      await grant();
      await disconnected(await view(last.external.port), () =>
        admin("users", { id: 2, suspended: true }).expect(200),
      );
      await assert.rejects(
        once(connect(last.external.port, "127.0.0.1"), "connect"),
        { code: "ECONNREFUSED" },
      );
    },
  );
});
import { inputState } from "../frontend/src/controls.js";
test("two fingers, diagonal, overlapping fire and focus loss", () => {
  const events = [];
  const input = inputState((k, d) => events.push([k, d]));
  input.update(1, ["ArrowRight", "ArrowUp"]);
  input.update(2, ["Enter"]);
  input.update(3, ["Enter"]);
  input.update(2, []);
  input.update(1, ["ArrowUp"]);
  input.clear();
  input.clear();
  assert.deepEqual(events, [
    ["ArrowRight", true],
    ["ArrowUp", true],
    ["Enter", true],
    ["ArrowRight", false],
    ["ArrowUp", false],
    ["Enter", false],
  ]);
});

test("exact worker session and RMS network policies", async () => {
  const { workerAllows, gameLimits, offlineLimits } =
    await import("./src/docker-command.js");
  const n = "zeta-" + randomUUID();
  const run = (flags) => [
    "run",
    "-i",
    "--name",
    n,
    ...flags,
    "-v",
    n + ":/save",
    "zetavnc",
    "240",
    "320",
  ];
  assert.deepEqual(gameLimits.slice(0, 4), [
    "--network",
    "zeta-game",
    "--dns",
    "1.1.1.1",
  ]);
  assert.deepEqual(offlineLimits.slice(0, 2), ["--network", "none"]);
  assert.deepEqual(gameLimits.slice(4), offlineLimits.slice(2));
  for (const flags of [gameLimits, offlineLimits])
    assert.ok(workerAllows(run(flags)));
  for (const extra of [
    ["--privileged"],
    ["--cap-add", "NET_ADMIN"],
    ["-v", "/var/run/docker.sock:/docker.sock"],
    ["--network", "host"],
  ])
    assert.ok(!workerAllows(run([...gameLimits, ...extra])));
  for (const [from, to] of [
    ["zeta-game", "host"],
    ["1.1.1.1", "127.0.0.1"],
    ["--read-only", "--privileged"],
  ])
    assert.ok(!workerAllows(run(gameLimits.map((x) => (x === from ? to : x)))));
  for (const restore of [true, false]) {
    const rms = (flags) => [
      "run",
      "--rm",
      "-i",
      ...flags,
      "-v",
      n + ":/save" + (restore ? "" : ":ro"),
      "--entrypoint",
      "tar",
      "zetavnc",
      ...(restore
        ? ["-xf", "-", "--no-same-owner", "--no-same-permissions"]
        : ["-cf", "-", "rms", "config"]),
    ];
    assert.ok(workerAllows(rms(offlineLimits)));
    assert.ok(!workerAllows(rms(gameLimits)));
  }
});
test("fail closed without bridge or firewall verification, and bounded late diagnostics", async () => {
  const { networkReady, verifyEgress, observeOutput, diagnosis } =
    await import("./src/egress.js");
  assert.equal(await networkReady("none", async () => true), false);
  assert.equal(
    await networkReady("restricted", () =>
      verifyEgress("/tmp/" + randomUUID()),
    ),
    false,
  );
  assert.equal(await networkReady("restricted", async () => false), false);
  assert.equal(await networkReady("restricted", async () => true), true);
  const reported = { onlineAllowed: true };
  observeOutput(reported)("ZETA_CONNECTION_FAILED");
  assert.match(diagnosis(reported), /tidak bisa menjangkau/);
  const item = { onlineAllowed: true };
  const watch = observeOutput(item);
  watch("startup".repeat(2000));
  assert.equal(diagnosis(item), null);
  watch("secret ConnectExcep");
  watch("tion: sensitive data");
  assert.match(diagnosis(item), /tidak bisa menjangkau/);
  assert.doesNotMatch(diagnosis(item), /secret|sensitive/);
  watch("ZETA_EGRESS_");
  watch("OFFLINE\n");
  assert.equal(item.onlineAllowed, false);
  assert.match(diagnosis(item), /belum diizinkan/);
});
test("dry-run prints isolated bridge and ordered filters without privileges", () => {
  const rules = execFileSync(
    "bash",
    ["deployment/scripts/game-egress.sh", "--dry-run"],
    { encoding: "utf8" },
  );
  assert.match(rules, /enable_icc=false/);
  assert.match(rules, /--ipv6=false/);
  for (const d of [
    "169.254.0.0/16",
    "10.0.0.0/8",
    "172.16.0.0/12",
    "192.168.0.0/16",
    "100.64.0.0/10",
    "25,465,587",
    "--hashlimit-mode srcip",
  ])
    assert.ok(
      rules.includes(d) && rules.indexOf(d) < rules.indexOf("-j ACCEPT"),
    );
  assert.match(rules, /-I DOCKER-USER 1 -i zeta-game -j ZETA-GAME/);
  assert.match(rules, /-I INPUT 1 -i zeta-game -j DROP/);
});
import { paused, decide, backoff, afkSchema } from "./src/afk.js";
import { workerAllows as permits } from "./src/docker-command.js";
test("agent exec is exact, pause crosses midnight, revive and retry ceilings", () => {
  const args = [
    "exec",
    "-i",
    "zeta-" + randomUUID(),
    "socat",
    "-",
    "TCP:127.0.0.1:5901",
  ];
  assert(permits(args));
  for (const bad of [
    [...args, "extra"],
    [...args.slice(0, -1), "TCP:127.0.0.1:5902"],
    ["exec", "-it", ...args.slice(2)],
  ])
    assert(!permits(bad));
  const p = { start_time: "23:45", minutes: 45, zone: "Asia/Jakarta" };
  assert(paused(p, new Date("2026-12-14T17:29Z")));
  assert(!paused(p, new Date("2026-12-14T17:30Z")));
  const c = afkSchema.parse({ mode: "relog", attempts: 1, limit: 1 }),
    a = {},
    b = {},
    now = Date.now();
  assert.equal(decide(c, a, { signal: "revive" }, now), "revive");
  assert.equal(decide(c, a, { signal: "revive" }, now + 5000), "attention");
  assert.equal(decide(c, b, { signal: "disconnect" }, now), "relog");
  assert.equal(decide(c, b, { signal: "disconnect" }, now + 5000), "wait");
  assert.equal(
    decide(c, b, { signal: "disconnect" }, now + 11000),
    "attention",
  );
  assert.equal(backoff(8), 300000);
  assert.throws(() => afkSchema.parse({ mode: "kill", sequence: "exec" }));
});
test("only loopback proxy may provide a forwarded IP", () => {
  const live = app.get("trust proxy");
  try {
    app.set("trust proxy", "loopback");
    const req = Object.create(app.request);
    req.app = app;
    req.headers = { "x-forwarded-for": "198.51.100.17" };
    req.socket = { remoteAddress: "192.0.2.2" };
    assert.equal(req.ip, "192.0.2.2");
    req.socket.remoteAddress = "127.0.0.1";
    assert.equal(req.ip, "198.51.100.17");
  } finally {
    app.set("trust proxy", live);
  }
});

import { ghost, heal, travel, warning } from "./src/assistant.js";
test("Ghost interrupts every automation and notifies once until manual release", () => {
  const alerts = [],
    now = Date.now();
  for (const mode of ["kill", "revive", "relog"]) {
    const c = afkSchema.parse({ mode }),
      a = { travel: { index: 0 } };
    assert.ok(ghost(c, a, { ghost: true }, now, (m) => alerts.push(m)));
    for (const signal of ["revive", "disconnect", "login", ""])
      assert.equal(decide(c, a, { signal, hp: 1 }, now), "ghost");
    assert.ok(
      ghost(c, a, { ghost: true, clear: true }, now + 200000, (m) =>
        alerts.push(m),
      ),
    );
    assert.equal(a.urgent, true);
    assert.equal(a.canResume, true);
    assert.equal(decide(c, a, { signal: "" }, now + 300000), "ghost");
  }
  assert.deepEqual(alerts, [warning, warning, warning]);
});
test("health cooldown, attempts, empty items, quotas and verified travel", () => {
  const rule = { threshold: 25, key: 49, cooldown: 10, limit: 3, attempts: 2 },
    c = afkSchema.parse({
      mode: "revive",
      hp: rule,
      mp: { ...rule, limit: 1 },
      routes: [{ name: "A", zone: "Zona 3", steps: [{ key: -2, wait: 100 }] }],
      route: "A",
      routeAttempts: 1,
    }),
    a = {},
    now = Date.now();
  assert.equal(heal(c, a, { hp: 10 }, now), "hp");
  assert.equal(heal(c, a, { hp: 10 }, now + 1000), "wait");
  assert.equal(heal(c, a, { hp: 10 }, now + 11000), "hp");
  assert.equal(heal(c, a, { hp: 10 }, now + 22000), "attention");
  assert.match(a.reason, /HP kritis/);
  const b = {};
  assert.equal(heal(c, b, { mp: 20 }, now), "mp");
  assert.equal(heal(c, b, { mp: 20 }, now + 12000), "attention");
  assert.equal(heal(c, {}, { empty: true }, now), "attention");
  const trip = { travel: { at: now, index: 0, failures: 0 } };
  assert.equal(travel(c, trip, {}, now), "route");
  assert.equal(trip.travel.key, -2);
  assert.equal(travel(c, structuredClone(trip), {}, now + 5000), "attention");
  assert.equal(travel(c, trip, { arrived: true }, now + 1000), "hunt");
  assert.equal(trip.travel, undefined);
  assert.throws(() =>
    afkSchema.parse({
      ...c,
      routes: [{ name: "A", zone: "X", steps: [{ key: 99, wait: 5 }] }],
    }),
  );
});
