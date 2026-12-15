import test from "node:test";
import assert from "node:assert/strict";
import { connect, createServer } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { provisionVpn } from "./src/vpn-profile.js";
import {
  vpnConfig,
  validVpnPeer,
  listenExternalVnc,
} from "./src/external-vnc.js";
const env = { VNC_VPN_ADDRESS: "10.77.0.1", VNC_VPN_HOST: "vnc.example.test" };
const interfaces = {
  wg0: [{ address: "10.77.0.1", netmask: "255.255.255.0" }],
};

test("VNC external requires a private WireGuard interface and rejects invalid peers", () => {
  const cfg = vpnConfig(env, interfaces);
  assert.equal(vpnConfig({}, interfaces), null);
  assert.equal(
    vpnConfig({ ...env, VNC_VPN_HOST: "10.77.0.1" }, interfaces).host,
    "10.77.0.1",
  );
  for (const invalid of [
    { ...env, VNC_VPN_ADDRESS: "0.0.0.0" },
    { ...env, VNC_VPN_ADDRESS: "8.8.8.8" },
    { ...env, VNC_VPN_INTERFACE: "eth0" },
    { ...env, VNC_VPN_HOST: "127.0.0.1" },
    { ...env, VNC_VPN_PORT_START: "80" },
    { ...env, VNC_VPN_PORT_END: "70000" },
  ])
    assert.throws(() => vpnConfig(invalid, interfaces));
  assert.throws(() => vpnConfig(env, {}));
  assert.ok(validVpnPeer(cfg, "10.77.0.2"));
  for (const ip of [
    "10.77.0.1",
    "10.77.0.0",
    "10.77.0.255",
    "10.77.1.2",
    "8.8.8.8",
    "::1",
  ])
    assert.equal(validVpnPeer(cfg, ip), false);
});

async function reservePort() {
  const s = createServer();
  await new Promise((resolve) => s.listen(0, "127.0.0.1", resolve));
  const p = s.address().port;
  await new Promise((resolve) => s.close(resolve));
  return p;
}
async function exchange(port, source) {
  return new Promise((resolve, reject) => {
    const socket = connect({ port, host: "127.0.0.1", localAddress: source });
    let text = "";
    socket.setTimeout(2000, () => socket.destroy(new Error("timeout")));
    socket.on("data", (chunk) => (text += chunk));
    socket.on("end", () => resolve(text));
    socket.on("close", () => resolve(text));
    socket.on("error", reject);
  });
}
test("only approved VPN peer reaches VNC proxy, failed auth is limited", async () => {
  const port = await reservePort();
  let forwards = 0;
  // Loopback simulates VPN traffic; production config rejects loopback.
  const cfg = {
    address: "127.0.0.1",
    prefix: "127.0.0",
    first: port,
    last: port,
  };
  const server = await listenExternalVnc(
    cfg,
    async (peer) => peer === "127.0.0.2",
    (socket) => {
      forwards++;
      socket.end("RFB 003.008\n");
    },
  );
  try {
    assert.equal(await exchange(port, "127.0.0.3"), "");
    assert.equal(await exchange(port, "127.0.0.2"), "RFB 003.008\n");
    for (let i = 0; i < 4; i++) await exchange(port, "127.0.0.2");
    assert.equal(await exchange(port, "127.0.0.2"), "");
    assert.equal(forwards, 5);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("occupied VNC ports are skipped without weakening the interface binding", async () => {
  const occupied = createServer();
  await new Promise((resolve) => occupied.listen(0, "127.0.0.1", resolve));
  const first = occupied.address().port;
  if (first >= 65534) {
    await new Promise((resolve) => occupied.close(resolve));
    return;
  }
  const server = await listenExternalVnc(
    {
      address: "127.0.0.1",
      prefix: "127.0.0",
      first,
      last: Math.min(first + 20, 65535),
    },
    async () => false,
    () => {},
  );
  try {
    assert.notEqual(server.address().port, first);
    assert.equal(server.address().address, "127.0.0.1");
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => occupied.close(resolve));
  }
});

test("VPN profile relay sends only the account ID and fails closed on invalid replies", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "zeta-profile-"));
  const path = join(dir, "vpn.sock");
  const fakeProfile =
    "[Interface]\nAddress = 10.77.240.2/32\n\n[Peer]\nAllowedIPs = 10.77.240.1/32\n";
  const server = createServer((socket) => {
    socket.once("data", (data) =>
      socket.end(data.toString() === "42\n" ? fakeProfile : "Error"),
    );
  }).listen(path);
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  });
  await once(server, "listening");
  assert.equal(await provisionVpn(42, path), fakeProfile);
  await assert.rejects(provisionVpn(43, path), { status: 503 });
  await assert.rejects(provisionVpn(42, path + ".missing"), { status: 503 });
});
import {
  publicVncConfig,
  peerKey,
  listenPublicVnc,
} from "./src/external-vnc.js";
test("public configuration and IPv6 rotation", () => {
  const e = { VNC_PUBLIC_HOST: "vnc.example.org" };
  assert.equal(publicVncConfig(e).first, 25000);
  for (const patch of [
    { MAX_INSTANCES: 101 },
    { VNC_PUBLIC_PORT_END: 26000 },
    { VNC_PUBLIC_HOST: "http://example.org" },
    { VNC_PUBLIC_BIND: "localhost" },
    { VNC_PUBLIC_PORT_START: "1e4" },
  ])
    assert.throws(() => publicVncConfig({ ...e, ...patch }));
  assert.equal(peerKey("::ffff:192.0.2.1"), "192.0.2.1");
  assert.equal(peerKey("2001:db8::1"), peerKey("2001:db8::2"));
});
test("public listener silent denial and fragmented SecurityResult lockout independent of rate window", async (t) => {
  const port = await reservePort();
  let now = Date.now();
  const server = await listenPublicVnc(
    { first: port, last: port, address: "127.0.0.1" },
    (ip) => ip !== "127.0.0.3",
    (s) => {
      s.write("RFB 003.008\n");
      s.observeRfb(Buffer.from("RFB 003.008\n"));
      s.observeRfb(Buffer.from([1, 2]));
      s.observeRfb(Buffer.alloc(19));
      s.observeRfb(Buffer.from([1]));
    },
    () => now,
  );
  t.after(() => server.close());
  assert.equal(await exchange(port, "127.0.0.3"), "");
  for (let i = 0; i < 5; i++)
    assert.match(await exchange(port, "127.0.0.2"), /^RFB/);
  now += 61000;
  assert.equal(await exchange(port, "127.0.0.2"), "");
  assert.match(await exchange(port, "127.0.0.4"), /^RFB/);
  now += 900000;
  assert.match(await exchange(port, "127.0.0.2"), /^RFB/);
});
test("concurrent Viewer limit is shared across listeners and released on close", async (t) => {
  const sessions = [],
    clients = [];
  t.after(() => {
    clients.forEach((c) => c.destroy());
    sessions.forEach((s) => s.close());
  });
  for (let i = 0; i < 4; i++) {
    const port = await reservePort();
    sessions.push(
      await listenPublicVnc(
        { first: port, last: port, address: "127.0.0.1" },
        () => true,
        (s) => {
          s.resume();
          s.write("RFB");
        },
      ),
    );
    if (i === 3) {
      assert.equal(await exchange(port, "127.0.0.5"), "");
      clients[0].destroy();
      await new Promise((r) => setTimeout(r, 25));
    }
    for (let n = 0; n < (i === 3 ? 1 : 4); n++) {
      const c = connect({ port, host: "127.0.0.1", localAddress: "127.0.0.5" });
      clients.push(c);
      assert.equal(String((await once(c, "data"))[0]), "RFB");
    }
  }
});
