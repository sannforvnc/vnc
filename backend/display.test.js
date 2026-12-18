import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { WebSocket } from "ws";
import { displayDir, dial, gateway, issue, verifier } from "./src/display.js";
const key = randomBytes(32),
  region = randomUUID(),
  sid = randomUUID(),
  origin = "https://example.test";
const lookup = (id) => (id === sid ? { user: 1, grants: ["live"] } : null);
test("tickets require correct signature, region, user, active session generation, lifetime and unused nonce", () => {
  const check = verifier(key, region);
  const ticket = issue(key, region, sid, 1, "live", 100);
  for (const t of [
    ticket + "A",
    issue(randomBytes(32), region, sid, 1, "live", 100),
    issue(key, "other", sid, 1, "live", 100),
    issue(key, region, "other", 1, "live", 100),
    issue(key, region, sid, 2, "live", 100),
    issue(key, region, sid, 1, "expired", 100),
  ])
    assert.equal(check(t, lookup, 101), undefined);
  assert.equal(check(ticket, lookup, 60100), undefined);
  assert.equal(check(ticket, lookup, 101).sid, sid);
  assert.equal(check(ticket, lookup, 102), undefined);
});
test("gateway forwards binary RFB via pinned socket, rejects foreign origin, replay and fifth viewer", async (t) => {
  const dir = displayDir(tmpdir()),
    rfb = createServer((s) => s.pipe(s));
  const target = {
    ...lookup(sid),
    clients: new Set(),
    connect: () => dial(dir.path),
  };
  const server = gateway({
    key,
    region,
    origin,
    lookup: (id) => (id === sid ? target : null),
  });
  t.after(() => {
    for (const c of target.clients) c.destroy();
    server.close();
    rfb.close();
    dir.close();
  });
  rfb.listen(dir.path + "/sock");
  await once(rfb, "listening");
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const open = async (
    token = issue(key, region, sid, 1, "live"),
    site = origin,
  ) => {
    const w = new WebSocket(
      "ws://127.0.0.1:" + server.address().port + "/vnc",
      ["binary", token],
      { origin: site },
    );
    w.on("error", () => {});
    await once(w, "open");
    return w;
  };
  const token = issue(key, region, sid, 1, "live");
  await assert.rejects(open(token, "https://other.example"));
  const client = await open(token);
  await assert.rejects(open(token));
  const read = once(client, "message");
  client.send(Buffer.from([255, 0, 1]));
  assert.deepEqual((await read)[0], Buffer.from([255, 0, 1]));
  await Promise.all([open(), open(), open()]);
  await assert.rejects(open());
});
import ssh2 from "ssh2";
const { Server, utils } = ssh2;
import { ssh, allowed } from "./src/region-admin.js";
import { suggestion, canStart, measured } from "./src/capacity.js";
test("SSH host confirmation happens before credentials, pin persists and rejects changes", async (t) => {
  for (const h of [
    "127.0.0.1",
    "10.0.0.1",
    "169.254.169.254",
    "::1",
    "192.168.0.1",
    "0.0.0.0",
    "::ffff:127.0.0.1",
  ])
    assert.equal(allowed(h), false);
  assert(allowed("8.8.8.8"));
  const secret = randomBytes(18).toString("hex");
  let received = 0;
  const server = new Server(
    { hostKeys: [utils.generateKeyPairSync("ed25519").private] },
    (client) => {
      client.on("error", () => {});
      client.on("authentication", (a) => {
        if (a.method === "password" && a.password === secret) {
          received++;
          a.accept();
        } else a.reject();
      });
    },
  );
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const endpoint = {
    host: "127.0.0.1",
    port: server.address().port,
    username: "test",
  };
  const pin = await ssh(endpoint);
  assert.match(pin, /^SHA256:/);
  await assert.rejects(
    ssh(endpoint, pin + "x", { password: secret }),
    (err) => !String(err).includes(secret),
  );
  assert.equal(received, 0);
  const c = await ssh(endpoint, pin, { password: secret });
  c.end();
  assert.equal(received, 1);
});
test("placement uses measured consumption, available RAM and CPU pressure", () => {
  const h = {
    ...measured("zeta-123 30% 300MiB / 512MiB"),
    cpu: 4,
    load: 0.2,
    free: 2 * 1024 ** 3,
  };
  assert.equal(suggestion(h, 2), 4);
  assert(canStart(h, 2, 3));
  assert(!canStart({ ...h, load: 5 }, 2, 3));
  assert(!canStart({ ...h, free: 700 * 1024 ** 2 }, 2, 3));
});
