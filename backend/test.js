import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { readFileSync } from "node:fs";
import { randomUUID, createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
import argon2 from "argon2";
const schema = "test_" + randomUUID().replaceAll("-", "");
process.env.PGOPTIONS = "-c search_path=" + schema;
process.env.ADMIN_HOST = "admin.test";
process.env.CALLBACK_SECRET = randomUUID();
delete process.env.GATEWAY_API_KEY;
const { pool, query } = await import("./src/db.js");
const { app } = await import("./src/app.js");
const { purchase, reconcile } = await import("./src/pay.js");
const { quota } = await import("./src/runtime.js");
const { inspect } = await import("./src/archive.js");
const pass = randomUUID(),
  auth = { email: "test@example.net", password: pass, name: "Tester" };
function client(host = "customer.test") {
  const agent = request.agent(app);
  return (path, body) => {
    const r = (
      path === "me" ? agent.get("/api/me") : agent.post("/api/" + path)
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
    await user("logout", {}).expect(200);
    await user("me").expect(401);
    await user("login", auth).expect(200);
    await other("register", { ...auth, email: "other@example.net" }).expect(
      200,
    );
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
      await operator("games/category", { name: "Sports" }).expect(403);
      await user("support", { question: "Question" }).expect(200);
      await operator("support", { id: 1, answer: "Answer" }).expect(200);
      assert.equal((await user("me")).body.tickets[0].answer, "Answer");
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
