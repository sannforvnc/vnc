import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import request from "supertest";
import { generateKeyPair, exportJWK, SignJWT } from "jose";
import { mailbox } from "./mail-fixture.js";
const schema = "email_" + randomBytes(6).toString("hex");
process.env.PGOPTIONS = "-c search_path=" + schema;
process.env.VPS_SECRET_KEY = randomBytes(32).toString("base64");
const { query, pool } = await import("./src/db.js");
const { app } = await import("./src/app.js");
app.set("trust proxy", "loopback");
const { schedule, deliver } = await import("./src/mail/queue.js");
const { validate, saveKey, key } = await import("./src/mail/provider.js");
const original = fetch;
test.before(async () => {
  await query("create schema " + schema);
  execFileSync(process.execPath, ["backend/src/setup.js"]);
});
test.after(async () => {
  global.fetch = original;
  await query("drop schema " + schema + " cascade");
  await pool.end();
});
const customer = request.agent(app);
const post = (route, data, host = "customer.test") =>
  customer
    .post("/api/" + route)
    .set(
      "X-Forwarded-For",
      route === "auth/google"
        ? "127.0.0.2"
        : data.email?.startsWith("legacy") || route.startsWith("account")
          ? "127.0.0.3"
          : "127.0.0.1",
    )
    .set("Host", host)
    .set("Origin", "http://" + host)
    .send(data);
const age = () =>
  query("update email_codes set created=created-interval '2 minutes'");
const email = "mail@example.net",
  personal = { name: "<Nina>", email, password: randomUUID() };
test("pending registration, cooldown, expiry, attempts, single use and reset link", async () => {
  const r = await post("register", personal).expect(200);
  assert(!r.headers["set-cookie"]);
  assert.deepEqual((await post("register", personal).expect(200)).body, r.body);
  assert((await post("login", personal).expect(403)).body.needsVerification);
  await post("resend-verification", { email }).expect(200);
  assert.equal((await query("select id from email_codes")).length, 1);
  const first = await mailbox(email);
  assert(!first.mail.html_body.includes("<Nina>"));
  await query("update email_codes set expires=now()-interval '1 minute'");
  await post("verify-email", { email, code: first.code }).expect(403);
  await age();
  await post("resend-verification", { email }).expect(200);
  const { code } = await mailbox(email);
  for (let i = 0; i < 5; i++)
    await post("verify-email", { email, code: "x" }).expect(403);
  await post("verify-email", { email, code }).expect(403);
  await age();
  await post("resend-verification", { email }).expect(200);
  const valid = await mailbox(email);
  await post("verify-email", { email, code: valid.code }).expect(200);
  await post("verify-email", { email, code: valid.code }).expect(403);
  await customer.get("/api/me").expect(200);
  await age();
  const forgot = await post("forgot-password", { email }).expect(200);
  assert.deepEqual(
    forgot.body,
    (
      await post("forgot-password", { email: "unknown@example.net" }).expect(
        200,
      )
    ).body,
  );
  const reset = await mailbox(email);
  const link = reset.mail.text_body.match(/#reset=([a-f0-9]+)/)[1];
  const data = { email, link, password: randomUUID() };
  await post("reset-password", data).expect(200);
  await customer.get("/api/me").expect(401);
  await post("reset-password", data).expect(403);
  await post("login", personal).expect(401);
  await post("login", data).expect(200);
  await post("forgot-password", { email }, "admin.test").expect(403);
});
test("Google claims, pre-registration takeover defense, local proof and admin isolation", async () => {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "demo" };
  global.fetch = async (url) => {
    assert(String(url).includes("/jwk/"));
    return Response.json({ keys: [jwk] });
  };
  Object.assign(process.env, {
    VITE_FIREBASE_API_KEY: "test",
    VITE_FIREBASE_AUTH_DOMAIN: "project.firebaseapp.com",
    VITE_FIREBASE_APP_ID: "demo",
    FIREBASE_PROJECT_ID: "project",
    VITE_FIREBASE_PROJECT_ID: "project",
  });
  const now = Math.floor(Date.now() / 1000);
  const base = {
    iss: "https://securetoken.google.com/project",
    aud: "project",
    exp: now + 3600,
    iat: now,
    auth_time: now,
    sub: "a",
    email_verified: true,
    email: "new@test.example",
    firebase: { sign_in_provider: "google.com" },
  };
  const sign = (patch) =>
    new SignJWT({ ...base, ...patch })
      .setProtectedHeader({ alg: "RS256", kid: "demo" })
      .sign(privateKey);
  const google = async (patch, status, extra = {}, host) =>
    post("auth/google", { idToken: await sign(patch), ...extra }, host).expect(
      status,
    );
  try {
    for (const p of [
      { iss: "bad" },
      { aud: "other" },
      { email_verified: false },
      { exp: now - 10 },
      { firebase: {} },
      { auth_time: now + 10 },
    ])
      await google(p, 401);
    await google({}, 403, {}, "admin.test");
    const page = await request(app).get("/login");
    assert.equal(
      page.headers["cross-origin-opener-policy"],
      "same-origin-allow-popups",
    );
    assert.match(
      page.headers["content-security-policy"],
      /identitytoolkit.googleapis.com/,
    );
    assert.equal(
      (await request(app).get("/login").set("Host", "admin.test")).headers[
        "cross-origin-opener-policy"
      ],
      "same-origin",
    );
    const [u] = await query(
      "insert into users(name,email,hash) values('Pending',$1,'pending') returning id",
      [base.email],
    );
    await query("insert into tokens(token,uid) values('pending',$1)", [u.id]);
    await google({}, 200);
    const [after] = await query("select * from users where id=$1", [u.id]);
    assert(
      !after.hash && after.email_verified_at && after.google_sub === base.sub,
    );
    assert.equal(
      (await query("select * from tokens where token='pending'")).length,
      0,
    );
    await age();
    const link = { email, sub: "b" };
    assert((await google(link, 200)).body.linkRequired);
    const { code } = await mailbox(email);
    await google(link, 200, { code });
    assert.equal(
      (await query("select google_sub from users where email=$1", [email]))[0]
        .google_sub,
      "b",
    );
    await google({ email: "third@example.org", sub: "third" }, 200);
  } finally {
    global.fetch = original;
  }
});
test("suppression, deduplicated reminders, encrypted settings, API errors and backoff", async () => {
  await query(
    "insert into subscriptions(uid,expires,slots,name) select id,now()+interval '7 days',1,'Test' from users where email=$1",
    [email],
  );
  await schedule();
  await schedule();
  assert.equal(
    (await query("select * from email_queue where kind='reminder'")).length,
    1,
  );
  const token = randomUUID();
  process.env.SMTP2GO_WEBHOOK_SECRET = token;
  const hook = () =>
    request(app)
      .post("/api/smtp2go/webhook")
      .send({ event: "bounce", rcpt: email });
  await hook().expect(403);
  await hook()
    .set("Authorization", "Bearer " + token)
    .expect(200);
  assert.equal(
    (await query("select reason from email_suppressions"))[0].reason,
    "bounce",
  );
  const synthetic = "api-" + randomBytes(16).toString("hex");
  try {
    global.fetch = async () => Response.json({ data: [] });
    await assert.rejects(validate(synthetic, "example.net"));
    global.fetch = async () => Response.json({ data: ["/email/send"] });
    await validate(synthetic, "example.net");
    await saveKey(synthetic);
    assert.equal(await key(), synthetic);
    assert(
      !JSON.stringify(await query("select * from email_settings")).includes(
        synthetic,
      ),
    );
    await query("update email_queue set status='skipped'");
    for (const status of [400, 429]) {
      const [j] = await query(
        "insert into email_queue(uid,email,kind) select id,email,'welcome' from users where google_sub='third' returning id",
      );
      global.fetch = async () =>
        Response.json({ data: { error: "error" } }, { status });
      await deliver();
      const [result] = await query(
        "select status,due>now() delayed from email_queue where id=$1",
        [j.id],
      );
      assert.equal(result.status, status === 400 ? "failed" : "pending");
      assert(result.delayed);
    }
  } finally {
    global.fetch = original;
  }
});
test("legacy grace deadline, email login, two-address confirmation, preferences and deletion", async () => {
  const pass = randomUUID(),
    address = "legacy@example.org";
  const { default: argon } = await import("argon2");
  const [legacy] = await query(
    "insert into users(name,email,hash,legacy_email) values('Legacy',$1,$2,true) returning id",
    [address, await argon.hash(pass)],
  );
  await post("login", { email: address, password: pass }).expect(200);
  await query("update email_settings set deadline=now()-interval '1 day'");
  for (const route of [
    "wallet/buy",
    "wallet/topup",
    "start",
    "start/template",
    "purchase",
  ])
    await post(route, {}).expect(403);
  await post("resend-verification", { email: address }).expect(200);
  const proof = await mailbox(address);
  await post("verify-email", { email: address, code: proof.code }).expect(200);
  await age();
  await post("request-login-code", { email: address }).expect(200);
  const login = await mailbox(address);
  await post("login-code", { email: address, code: login.code }).expect(200);
  await post("account/preferences", {
    lang: "en",
    receipts: true,
    reminders: false,
    servers: false,
    announcements: false,
  }).expect(200);
  assert.equal(
    (await customer.get("/api/account").expect(200)).body.prefs.reminders,
    false,
  );
  const change = { email: "next@example.net" };
  await age();
  await post("account/change", change).expect(200);
  change.code = (await mailbox(address)).code;
  change.newCode = (await mailbox(change.email)).code;
  await post("account/change", change).expect(200);
  await customer.get("/api/me").expect(401);
  await post("login", { email: change.email, password: pass }).expect(200);
  await age();
  await post("account/change", { action: "delete" }).expect(200);
  await post("account/change", {
    action: "delete",
    code: (await mailbox(change.email)).code,
  }).expect(200);
  assert(
    (await query("select suspended from users where id=$1", [legacy.id]))[0]
      .suspended,
  );
});
test("SMTP2GO HTTP contract, accepted email_id, code limits and suppression", async (t) => {
  const { createServer } = await import("node:http");
  const { once } = await import("node:events");
  const { issue } = await import("./src/mail/queue.js");
  const { tx } = await import("./src/db.js");
  const address = "delivery@example.net";
  const [recipient] = await query(
    "insert into users(name,email) values('Mail',$1) returning id,email",
    [address],
  );
  await query("update email_queue set status='skipped' where status='pending'");
  const requests = [];
  const mock = createServer(async (req, res) => {
    let raw = "";
    for await (const part of req) raw += part;
    requests.push({
      path: req.url,
      mail: JSON.parse(raw),
      authenticated: req.headers["x-smtp2go-api-key"] === (await key()),
    });
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        data: { email_id: "tracking-id", succeeded: 1, failed: 0 },
      }),
    );
  });
  mock.listen(0, "127.0.0.1");
  await once(mock, "listening");
  t.after(() => {
    global.fetch = original;
    mock.close();
  });
  global.fetch = (url, opt) =>
    original(
      "http://127.0.0.1:" + mock.address().port + new URL(url).pathname,
      opt,
    );
  const ask = () => tx((q) => issue(q, recipient, "verify", "127.0.0.1"));
  assert(await ask());
  await deliver();
  assert.equal(requests.length, 1);
  assert(requests[0].authenticated);
  assert.equal(requests[0].path, "/v3/email/send");
  assert.match(requests[0].mail.sender, /no-reply@example.net/);
  assert.equal(
    (
      await query("select email_id from email_queue where uid=$1", [
        recipient.id,
      ])
    )[0].email_id,
    "tracking-id",
  );
  await query(
    "insert into email_suppressions(email,reason) values($1,'spam')",
    [address],
  );
  for (let i = 1; i < 5; i++) {
    await age();
    assert(await ask());
    await deliver();
  }
  assert.equal(requests.length, 1);
  await age();
  assert.equal(await ask(), false);
});
