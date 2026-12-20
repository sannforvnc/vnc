import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { pool, query } from "../backend/src/db.js";

assert.match(process.env.PGDATABASE, /^zeta_rust_test_\d+_\d+$/);
assert.match(
  process.env.DATABASE_URL,
  new RegExp(
    `^postgresql://[^/@:]+@localhost/${process.env.PGDATABASE}\\?host=/var/run/postgresql$`,
  ),
);
const finder = createServer().listen(0, "127.0.0.1");
await once(finder, "listening");
const port = finder.address().port;
await new Promise((resolve) => finder.close(resolve));
const service = spawn(process.argv[2], ["check-sessions", String(port)], {
  stdio: ["ignore", "ignore", "inherit"],
});
const closed = once(service, "exit");
const api = `http://127.0.0.1:${port}/api`;
const post = async (
  path,
  token,
  {
    host = "customer.example.test",
    name = "customer",
    origin = `https://${host}`,
    duplicate = false,
  } = {},
) => {
  // Use node:http to exercise the same Host header nginx sends upstream.
  const { request } = await import("node:http");
  return new Promise((resolve, reject) => {
    const req = request(
      api + path,
      {
        method: "POST",
        headers: {
          Host: host,
          Origin: origin,
          Cookie: `${name}=${token}${duplicate ? `; ${name}=${token}` : ""}`,
        },
        timeout: 3000,
      },
      (response) => {
        response.resume();
        response.once("end", () => resolve(response));
      },
    );
    req.on("error", reject);
    req.on("timeout", () =>
      req.destroy(new Error("Session request timed out")),
    );
    req.end();
  });
};

try {
  let ready = false;
  for (let i = 0; service.exitCode === null && i < 80; i++) {
    try {
      if (
        (await fetch(api + "/health", { signal: AbortSignal.timeout(200) })).ok
      ) {
        ready = true;
        break;
      }
    } catch {}
    await delay(50);
  }
  assert.ok(ready);
  const [{ id: uid }] = await query(
    "insert into users(email,name) values('rust-session@example.test','Test') returning id",
  );
  const [{ id: aid }] = await query(
    "insert into admins(email,hash) values('rust-admin@example.test','fixture') returning id",
  );
  async function issue({ admin = false, ttl = "1 hour", cap = null } = {}) {
    const token = randomBytes(32).toString("hex");
    const hash = createHash("sha256").update(token).digest("hex");
    await query(
      "insert into tokens(token,uid,aid,expires,absolute_end) values($1,$2,$3,now()+$4::interval,now()+$5::interval)",
      [hash, admin ? null : uid, admin ? aid : null, ttl, cap],
    );
    return token;
  }
  const persistent = await issue({ cap: "2 days" });
  const ordinary = await issue();
  const expired = await issue({ ttl: "-1 minute" });
  const capped = await issue({ cap: "-1 minute" });
  const admin = await issue({ admin: true });
  const adminOpts = { host: "admin.example.test", name: "admin" };

  assert.equal(
    (
      await post("/activity", persistent, {
        origin: "https://elsewhere.example.test",
      })
    ).statusCode,
    403,
  );
  assert.equal(
    (await post("/activity", persistent, { duplicate: true })).statusCode,
    401,
  );
  assert.equal((await post("/activity", expired)).statusCode, 401);
  assert.equal((await post("/activity", capped)).statusCode, 401);
  assert.equal(
    (await post("/activity", persistent, adminOpts)).statusCode,
    401,
  );
  assert.equal((await post("/activity", admin)).statusCode, 401);
  assert.equal((await post("/activity", admin, adminOpts)).statusCode, 403);
  const renewed = await post("/activity", persistent);
  assert.equal(renewed.statusCode, 200);
  assert.equal(renewed.headers["cache-control"], "no-store");
  assert.match(
    renewed.headers["set-cookie"][0],
    /^customer=[a-f0-9]{64}; Max-Age=17\d{4}; Path=\/; HttpOnly; Secure; SameSite=Lax$/,
  );
  assert.equal(
    (await post("/activity", ordinary)).headers["set-cookie"],
    undefined,
  );
  const [{ clamped }] = await query(
    "select expires=absolute_end clamped from tokens where token=$1",
    [createHash("sha256").update(persistent).digest("hex")],
  );
  assert.ok(clamped);

  assert.equal((await post("/logout", persistent)).statusCode, 200);
  assert.equal((await post("/activity", persistent)).statusCode, 401);
  assert.equal((await post("/activity", ordinary)).statusCode, 200);
  assert.equal((await post("/logout-all", ordinary)).statusCode, 200);
  assert.equal((await post("/activity", ordinary)).statusCode, 401);
  assert.equal(
    (await query("select count(*) from tokens where uid=$1", [uid]))[0].count,
    "0",
  );
  const adminLogout = await post("/logout-all", admin, adminOpts);
  assert.equal(adminLogout.statusCode, 200);
  assert.match(
    adminLogout.headers["set-cookie"][0],
    /^admin=; Max-Age=0;.*SameSite=Strict$/,
  );
  assert.equal((await post("/logout-all", admin, adminOpts)).statusCode, 401);
  console.log(
    "Rust sessions: Node token format, host/origin checks, sliding expiry, and revocation verified.",
  );
} finally {
  service.kill();
  await closed;
  await pool.end();
}
