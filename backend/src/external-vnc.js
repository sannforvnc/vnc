import { networkInterfaces } from "node:os";
import { isIP, createServer } from "node:net";

function octets(address) {
  return isIP(address) === 4 ? address.split(".").map(Number) : null;
}
function privateAddress(parts) {
  return (
    parts &&
    (parts[0] === 10 ||
      (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
      (parts[0] === 192 && parts[1] === 168))
  );
}
export function vpnConfig(env = process.env, interfaces = networkInterfaces()) {
  if (!env.VNC_VPN_ADDRESS && !env.VNC_VPN_HOST) return null;
  const address = env.VNC_VPN_ADDRESS,
    host = env.VNC_VPN_HOST,
    name = env.VNC_VPN_INTERFACE || "wg0";
  const parts = octets(address);
  const first = Number(env.VNC_VPN_PORT_START || 5900),
    last = Number(env.VNC_VPN_PORT_END || 5999);
  if (
    !privateAddress(parts) ||
    parts[3] === 0 ||
    parts[3] === 255 ||
    !/^wg[a-zA-Z0-9_-]{0,12}$/.test(name) ||
    !host ||
    host.length > 253 ||
    (host !== address &&
      !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(
        host,
      )) ||
    !Number.isInteger(first) ||
    !Number.isInteger(last) ||
    first < 1024 ||
    last > 65535 ||
    first > last ||
    last - first > 999 ||
    !(interfaces[name] || []).some(
      (i) => i.address === address && i.netmask === "255.255.255.0",
    )
  ) {
    throw new Error(
      "Konfigurasi VNC VPN tidak valid atau interface VPN tidak siap",
    );
  }
  return {
    address,
    host,
    name,
    first,
    last,
    prefix: parts.slice(0, 3).join("."),
  };
}
export function validVpnPeer(config, address) {
  const p = octets(address);
  return !!(
    config &&
    p &&
    p.slice(0, 3).join(".") === config.prefix &&
    p[3] !== 0 &&
    p[3] !== 255 &&
    address !== config.address
  );
}

// Each session listens only on the WireGuard interface and checks the peer
// address and current account authorization before starting any proxy.
export async function listenExternalVnc(config, authorize, connect) {
  const attempts = new Map();
  const server = createServer((socket) => {
    socket.on("error", () => socket.destroy());
    const peer = socket.remoteAddress;
    const now = Date.now();
    for (const [ip, state] of attempts)
      if (now - state.start >= 60000) attempts.delete(ip);
    if (!validVpnPeer(config, peer)) return socket.destroy();
    const state = attempts.get(peer) || { start: now, count: 0 };
    state.count++;
    attempts.set(peer, state);
    if (state.count > 5) return socket.destroy();
    const timer = setTimeout(() => socket.destroy(), 5000);
    Promise.resolve()
      .then(() => authorize(peer))
      .then((allowed) => {
        clearTimeout(timer);
        if (!allowed || socket.destroyed) return socket.destroy();
        socket.vpnPeer = peer;
        try {
          connect(socket, allowed);
        } catch {
          socket.destroy();
        }
      })
      .catch(() => {
        clearTimeout(timer);
        socket.destroy();
      });
  });
  return listen(server, config);
}
let nextPort = 0;
async function listen(server, config) {
  const size = config.last - config.first + 1;
  for (let i = 0; i < size; i++) {
    const port =
      config.first + (((config.mode === "public" ? nextPort : 0) + i) % size);
    try {
      await new Promise((resolve, reject) => {
        const onError = (error) => {
          server.removeListener("listening", onListening);
          reject(error);
        };
        const onListening = () => {
          server.removeListener("error", onError);
          resolve();
        };
        server.once("error", onError);
        server.once("listening", onListening);
        server.listen(port, config.address);
      });
      server.on("error", () => {
        if (server.listening) server.close();
      });
      if (config.mode === "public") nextPort = port - config.first + 1;
      return server;
    } catch (error) {
      if (error.code !== "EADDRINUSE") throw error;
    }
  }
  throw new Error("Port VNC penuh");
}
import { ipKeyGenerator } from "express-rate-limit";
export function publicVncConfig(env = process.env) {
  const host = env.VNC_PUBLIC_HOST,
    address = env.VNC_PUBLIC_BIND ?? "0.0.0.0",
    start = env.VNC_PUBLIC_PORT_START ?? "25000",
    end = env.VNC_PUBLIC_PORT_END ?? "25099",
    first = Number(start),
    last = Number(end),
    capacity = Number(env.MAX_INSTANCES ?? 5);
  if (
    !host ||
    host.length > 253 ||
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(host) ||
    !isIP(address) ||
    address.includes("%") ||
    ![start, end].every((v) => /^\d{4,5}$/.test(v)) ||
    first < 1024 ||
    last > 65535 ||
    last - first >= 1000 ||
    !Number.isInteger(capacity) ||
    capacity < 1 ||
    last - first + 1 < capacity
  )
    throw Error("Konfigurasi VNC publik tidak valid");
  return { mode: "public", host, address, first, last };
}
export function externalConfig(env = process.env) {
  switch (env.VNC_EXTERNAL_MODE) {
    case "off":
      return null;
    case "public":
      return publicVncConfig(env);
    case undefined:
    case "vpn":
      return vpnConfig(env);
    default:
      throw Error("Mode VNC tidak valid");
  }
}
export function peerKey(ip) {
  if (!isIP(ip)) throw Error("IP tidak valid");
  return ipKeyGenerator(ip.replace(/^::ffff:(?=\d+\.)/i, ""), 64);
}
// Count only the server-side framing bytes. Never buffer challenge/response data.
export function securityResult(report) {
  let pos = 0,
    resultAt = 0,
    failed = false,
    done = false;
  return (chunk) => {
    if (done) return;
    for (const byte of chunk) {
      if (pos === 12) resultAt = byte === 0 ? 32 : 13 + byte + 16;
      if (pos >= resultAt && resultAt) {
        failed ||= byte !== 0;
        if (pos === resultAt + 3) {
          done = true;
          report(!failed);
          return;
        }
      }
      pos++;
    }
  };
}
const activeByPeer = new Map();
export async function listenPublicVnc(
  config,
  authorize,
  connect,
  clock = Date.now,
) {
  const peers = new Map(),
    all = {};
  let open = 0;
  function attempt(state, now, limit) {
    if (now < state.block) return false;
    if (!state.reset || now >= state.reset) {
      state.reset = now + 60000;
      state.count = 0;
    }
    if (++state.count <= limit) return true;
    state.strikes = Math.min(5, (state.strikes || 0) + 1);
    state.block = now + 30000 * 2 ** state.strikes;
    return false;
  }
  function fail(s, max) {
    const now = clock();
    if (!s.until || now >= s.until) {
      s.until = now + 900000;
      s.bad = 0;
    }
    if (++s.bad >= max) s.block = now + 900000;
  }
  const server = createServer({ pauseOnConnect: true }, (socket) => {
    socket.on("error", () => socket.destroy());
    const now = clock(),
      peer = peerKey(socket.remoteAddress);
    if (peers.size >= 2048)
      for (const [k, s] of peers)
        if (Math.max(s.reset || 0, s.block || 0, s.until || 0) <= now)
          peers.delete(k);
    if (!peers.has(peer) && peers.size >= 2048) return socket.destroy();
    const state = peers.get(peer) || {};
    peers.set(peer, state);
    const active = activeByPeer.get(peer) || 0;
    if (active >= 12) return socket.destroy();
    if (!attempt(state, now, 5) || !attempt(all, now, 30) || open >= 4)
      return socket.destroy();
    open++;
    activeByPeer.set(peer, active + 1);
    const timer = setTimeout(() => socket.destroy(), 10000);
    socket.once("close", () => {
      open--;
      const remaining = activeByPeer.get(peer) - 1;
      if (remaining) activeByPeer.set(peer, remaining);
      else activeByPeer.delete(peer);
      clearTimeout(timer);
    });
    socket.publicPeer = peer;
    socket.observeRfb = securityResult((success) => {
      clearTimeout(timer);
      if (!success) {
        fail(state, 5);
        fail(all, 20);
        socket.destroy();
      } else {
        state.bad = 0;
        socket.setTimeout(30 * 60000, () => socket.destroy());
      }
    });
    Promise.resolve()
      .then(() => authorize(peer))
      .then((ok) => {
        if (
          !ok ||
          socket.destroyed ||
          !server.listening ||
          clock() < state.block ||
          clock() < all.block
        )
          return socket.destroy();
        connect(socket, ok);
      })
      .catch(() => socket.destroy());
  });
  return listen(server, config);
}
