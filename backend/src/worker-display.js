import { WebSocket, createWebSocketStream } from "ws";
import { displayDir, dial, gateway, bridge } from "./display.js";
import { listenPublicVnc, externalConfig } from "./external-vnc.js";
import { send } from "./worker-wire.js";
import { relayPath } from "./relay.js";
const sessions = new Map();
const lookup = (id) => {
  const row = sessions.get(id);
  return row?.until > Date.now() ? row : null;
};
export function register(id) {
  const dir = displayDir();
  const row = { ...dir, clients: new Set(), connect: () => dial(dir.path) };
  sessions.set(id, row);
  return {
    path: dir.path,
    mount: dir.mount,
    close() {
      if (sessions.get(id) === row) sessions.delete(id);
      row.until = 0;
      row.server?.close();
      for (const s of row.clients) s.destroy();
      dir.close();
    },
  };
}
export function startGateway() {
  const origin = process.env.ZETA_WEB_ORIGIN;
  if (!origin) return false;
  if (new URL(origin).origin !== origin || !origin.startsWith("https://"))
    throw Error("ZETA_WEB_ORIGIN harus origin HTTPS");
  const server = gateway({
    key: process.env.ZETA_WORKER_KEY,
    region: process.env.ZETA_REGION_ID,
    origin,
    lookup,
  });
  server.listen(6090, "127.0.0.1");
  return true;
}
export function update(socket, id, data) {
  const row = sessions.get(id);
  if (!row) return;
  Object.assign(row, {
    until: data ? Date.now() + 35000 : 0,
    user: data?.user,
    grants: data?.grants || [],
    ips: data?.ips || [],
    unlocked: data?.unlocked === true,
  });
  const allowed = (ip) =>
    lookup(id) === row &&
    (row.unlocked ||
      row.ips.some(
        (p) => p.ip.replace(/\/32$/, "") === ip && p.until > Date.now(),
      ));
  for (const s of row.clients)
    if (
      !data ||
      (s.grant && !row.grants.includes(s.grant)) ||
      (s.publicPeer && !allowed(s.publicPeer))
    )
      s.destroy();
  if (
    !data?.public ||
    row.opening ||
    row.server ||
    process.env.VNC_EXTERNAL_MODE !== "public"
  )
    return;
  row.opening = true;
  Promise.resolve()
    .then(() =>
      listenPublicVnc(
        externalConfig({
          ...process.env,
          VNC_PUBLIC_HOST: process.env.VNC_PUBLIC_HOST || data.host,
        }),
        (ip) => allowed(ip) && row.clients.size < 4,
        (s) => {
          if (!allowed(s.publicPeer) || row.clients.size >= 4)
            return s.destroy();
          const rfb = row.connect();
          row.clients.add(s);
          s.once("close", () => row.clients.delete(s));
          rfb.on("data", s.observeRfb);
          bridge(s, rfb);
        },
      ),
    )
    .then((server) => {
      if (!lookup(id) || sessions.get(id) !== row) return server.close();
      row.server = server;
      send(socket, ["port", id, server.address().port]);
    })
    .catch(() => console.warn("Listener VNC region tidak tersedia"))
    .finally(() => (row.opening = false));
}
export function openRelay(url, id, secret) {
  const row = lookup(id);
  if (!row || row.clients.size >= 4) return;
  const ws = new WebSocket(new URL(relayPath, url), {
    headers: { "X-Zeta-Display": secret },
    handshakeTimeout: 5000,
    maxPayload: 262144,
  });
  ws.on("error", () => ws.terminate());
  const stream = createWebSocketStream(ws);
  stream.on("error", () => ws.terminate());
  row.clients.add(stream);
  ws.once("close", () => row.clients.delete(stream));
  ws.once("open", () => {
    try {
      bridge(stream, row.connect());
    } catch {
      ws.terminate();
    }
  });
}
setInterval(() => {
  for (const [id, row] of sessions)
    if (!lookup(id)) for (const s of row.clients) s.destroy();
}, 5000).unref();
