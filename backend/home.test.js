import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import argon from "argon2";
import request from "supertest";
const schema = "home_" + randomUUID().replaceAll("-", "");
process.env.PGOPTIONS = "-c search_path=" + schema;
process.env.ADMIN_HOST = "admin.test";
const { pool, query, grant, tx } = await import("./src/db.js");
const { app } = await import("./src/app.js");
const { refresh, claim } = await import("./src/vps/inventory.js");
const { tick } = await import("./src/vps/worker.js");
const { civo } = await import("./src/vps/providers/civo.js");
const { forbidden, publicOffer } = await import("./src/vps/public.js");
const pass = randomUUID(),
  email = "home@example.test",
  client = request.agent(app),
  other = request.agent(app);
const post = (path, data, agent = client, host = "user.test") =>
  agent
    .post("/api/" + path)
    .set("Host", host)
    .set("Origin", "http://" + host)
    .send(data);
const get = (path, agent = client) =>
  agent.get("/api/" + path).set("Host", "user.test");
test.before(async () => {
  await query("create schema " + schema);
  execFileSync(process.execPath, ["backend/src/setup.js"]);
  const hash = await argon.hash(pass);
  await query(
    "insert into users(name,email,hash,email_verified_at) values('Home',$1,$2,now()),('Other','other@example.test',$2,now())",
    [email, hash],
  );
  await query("insert into admins(email,hash) values($1,$2)", [email, hash]);
});
test.after(async () => {
  await query("drop schema " + schema + " cascade");
  await pool.end();
});
test("session boundaries, cookie isolation and revocation", async () => {
  const login = { email, password: pass, remember: true };
  const admin = await post(
    "login",
    login,
    request.agent(app),
    "admin.test",
  ).expect(200);
  assert.match(
    admin.headers["set-cookie"][0],
    /Max-Age=43200;.*SameSite=Strict/,
  );
  const login1 = await post("login", login).expect(200);
  const cookie = login1.headers["set-cookie"][0];
  assert.match(cookie, /Max-Age=2592000;.*HttpOnly; SameSite=Lax/);
  assert(!cookie.includes("Domain="));
  assert.equal(
    (await post("activity", {}).expect(200)).headers["set-cookie"],
    undefined,
  );
  await query(
    "update tokens set expires=now()+interval '1 day',absolute_end=now()+interval '3 days' where uid=1",
  );
  assert.match(
    (await post("activity", {}).expect(200)).headers["set-cookie"][0],
    /Max-Age=25920?0|Max-Age=259199/,
  );
  await query("update tokens set absolute_end=now() where uid=1");
  await get("me").expect(401);
  const normal = await post("login", { email, password: pass }).expect(200);
  assert.match(normal.headers["set-cookie"][0], /Max-Age=43200;/);
  await query("update tokens set expires=now() where uid=1");
  await get("me").expect(401);
  await post("login", login).expect(200);
  await post("logout", {}).expect(200);
  assert.equal(
    (await query("select * from tokens where uid=1 and expires>now()")).length,
    0,
  );
});
test("different slot counts remain scoped to paid periods under concurrent renewal", async () => {
  const buy = (slots) =>
    tx((q) =>
      grant(
        q,
        1,
        { name: "Plan" + slots, days: 1, slots, afk_slots: slots },
        new Date(),
      ),
    );
  await buy(2);
  await Promise.all([buy(1), buy(4)]);
  const periods = await query("select * from rental_periods order by starts");
  assert.equal(periods.length, 3);
  assert.equal(periods[2].ends - periods[0].starts, 3 * 86400000);
  assert.equal(+periods[1].starts, +periods[0].ends);
  assert.equal((await query("select slots from current_rental"))[0].slots, 2);
  await query(
    "update rental_periods set starts=starts-interval '25 hours', ends=ends-interval '25 hours'",
  );
  assert.equal(
    (await query("select afk_slots from current_rental"))[0].afk_slots,
    periods[1].slots,
  );
});
test("one-use voucher, invalid and expired redemption", async () => {
  await post("login", { email, password: pass }).expect(200);
  const code = randomUUID();
  await query(
    "insert into rental_vouchers(digest,aid,plan,expires) values($1,1,$2,now())",
    [
      createHash("sha256").update(code).digest("hex"),
      { name: "Gift", days: 7, slots: 2 },
    ],
  );
  await post("voucher", { code }).expect(409);
  await query("update rental_vouchers set expires=now()+interval '1 minute'");
  const result = await Promise.all([
    post("voucher", { code }),
    post("voucher", { code }),
  ]);
  assert.deepEqual(result.map((r) => r.status).sort(), [200, 409]);
  assert.equal(
    (await query("select 1 from rental_periods where name='Gift'")).length,
    1,
  );
});
test("inventory, single use IP claim, DTO, cross-owner denial and queued recovery", async () => {
  await post("login", { email, password: pass }).expect(200);
  await post(
    "login",
    { email: "other@example.test", password: pass },
    other,
  ).expect(200);
  const [a] = await query(
    "insert into provider_accounts(provider,label,secret,mask,status,max_instances,budget,regions) values('civo','X','{}','x','active',5,1,'{}') returning *",
  );
  const ip = "192.0.2.5",
    remote = randomUUID(),
    code = randomUUID(),
    calls = [];
  let fail = false;
  const p = civo(1234, "fixture", async (url, init) => {
    calls.push(init.method + " " + url.pathname);
    if (url.pathname.endsWith("/regions"))
      return Response.json([{ code: "LON1", features: { iaas: true } }]);
    assert.equal(url.searchParams.get("region"), "LON1");
    if (url.pathname.endsWith("/quota"))
      return Response.json(
        Object.fromEntries(
          ["instance_count", "ram_mb", "disk_gb", "cpu_core"].flatMap((k) => [
            [k + "_limit", 10000],
            [k + "_usage", 1],
          ]),
        ),
      );
    const item = {
      id: remote,
      hostname: "vpc.civo.com",
      public_ip: ip,
      size: "g3.small",
      status: "ACTIVE",
    };
    if (fail && url.pathname.endsWith("/soft_reboots"))
      return new Response("civo.com: failed", { status: 409 });
    return Response.json(
      url.pathname.endsWith("instances")
        ? { items: [item], pages: 1 }
        : url.pathname.endsWith("recovery")
          ? { result: true }
          : item,
    );
  });
  await refresh(a, p);
  await query(
    "update cloud_inventory set claim_hash=$1,claim_ip=ip,claim_until=now(),lease_end=now()+interval '2 days',price=5000",
    [createHash("sha256").update(code).digest("hex")],
  );
  await post("vps/claim", { ip }).expect(400);
  await post("vps/claim", { ip, code }).expect(403);
  await query(
    "update cloud_inventory set claim_until=now()+interval '1 minute'",
  );
  await post("vps/claim", { ip, code: randomUUID() }).expect(403);
  await post("vps/claim", { ip: "192.0.2.8", code }).expect(403);
  await claim(1, { ip, code }, () => p);
  await post("vps/claim", { ip, code }, other).expect(403);
  const r = await get("vps").expect(200),
    { id } = r.body[0];
  assert(!forbidden.test(r.text));
  assert(!r.text.includes(remote));
  assert(
    !forbidden.test(
      JSON.stringify(
        publicOffer({
          location: "Civo",
          image: remote,
          region: "LON1",
          os: "g3.small",
        }),
      ),
    ),
  );
  assert.deepEqual((await get("vps", other)).body, []);
  for (const route of ["password", "report", "action", "status"])
    await post(
      "vps/" + route,
      { id, action: "start", requestId: randomUUID() },
      other,
    ).expect(403);
  await post(
    "vps/renew",
    { id, price: 5000, unit: "month", requestId: randomUUID() },
    other,
  ).expect(409);
  const action = {
    id,
    action: "recovery",
    confirm: true,
    requestId: randomUUID(),
  };
  await post("vps/action", { ...action, action: "delete" }).expect(403);
  await post("vps/action", { ...action, action: "hard" }).expect(409);
  await post("vps/action", { ...action, confirm: false }).expect(400);
  await post("vps/action", action).expect(200);
  await post("vps/action", action).expect(200);
  await tick(() => p);
  assert.deepEqual(calls.slice(-3), [
    "PUT /v2/instances/" + remote + "/recovery",
    "GET /v2/instances/" + remote + "/recovery",
    "POST /v2/instances/" + remote + "/soft_reboots",
  ]);
  assert.equal((await get("vps")).body[0].history[0].status, "selesai");
  assert.equal((await query("select * from jobs")).length, 0);
  for (const kind of ["stop", "start", "reboot", "hard", "tags"]) {
    fail = kind === "reboot";
    await post("vps/action", {
      ...action,
      action: kind,
      tag: "web",
      requestId: randomUUID(),
    }).expect(200);
    await tick(() => p);
    const response = await get("vps").expect(200);
    assert(!forbidden.test(response.text));
    assert.equal(
      response.body[0].history[0].status,
      fail ? "gagal" : "selesai",
    );
  }
  assert(calls.some((c) => c.endsWith("/hard_reboots")));
  const admin = request.agent(app);
  await post("login", { email, password: pass }, admin, "admin.test").expect(
    200,
  );
  const { otp } = await import("./src/factors.js"),
    { seal } = await import("./src/vps/crypto.js");
  const { randomBytes } = await import("node:crypto");
  process.env.VPS_SECRET_KEY = randomBytes(32).toString("base64");
  process.env.PUBLIC_URL = "https://example.test";
  await query(
    "insert into vps_sizes values(1,'g3.small',512,1,5,true),(1,'large',1024,1,10,true); update vps_plans set active=true,unit='month',price=5000 where id=1;insert into vps_plan_provider_map values(1,1,'large',2,'month',null)",
  );
  const [order] = await query("select id from vps_orders");
  async function control(action, options) {
    const key = randomBytes(20);
    await query(
      "insert into factors(owner,secret,enabled) values('admin:1',$1,true) on conflict(owner) do update set secret=$1,last_step=0",
      [seal(key.toString("base64"), "admin:1")],
    );
    return post(
      "cloud/action",
      {
        action,
        id: order.id,
        requestId: randomUUID(),
        password: pass,
        otp: otp(key, Math.floor(Date.now() / 30000)),
        ...options,
      },
      admin,
      "admin.test",
    );
  }
  assert.equal(
    (await control("resize", { confirm: true, price: 5000, plan: 1 })).status,
    200,
  );
  await tick(() => p);
  assert.equal((await query("select slug from vps_orders"))[0].slug, "large");
  assert.equal((await control("rdns", {})).status, 200);
  await tick(() => p);
  assert(calls.includes("PUT /v2/instances/" + remote));
  assert.equal((await control("delete", { confirm: "wrong" })).status, 400);
  assert.equal(
    (
      await control("transfer", {
        confirm: r.body[0].hostname,
        email: "other@example.test",
      })
    ).status,
    200,
  );
  await tick(() => p);
  assert.deepEqual((await get("vps")).body, []);
  assert.equal((await get("vps", other)).body[0].id, id);
  assert.equal(
    (await control("delete", { confirm: r.body[0].hostname })).status,
    200,
  );
  await tick(() => p);
  assert(calls.includes("DELETE /v2/instances/" + remote));
  await post("profile", {
    name: "Home",
    theme: "Light Glass",
    password: randomUUID(),
    old: pass,
  }).expect(200);
  await get("me").expect(401);
});
