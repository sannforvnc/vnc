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
  for (let port = config.first; port <= config.last; port++) {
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
      return server;
    } catch (error) {
      if (error.code !== "EADDRINUSE") throw error;
    }
  }
  throw new Error("Port VNC VPN penuh");
}
