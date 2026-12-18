import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { createConnection } from "node:net";
import {
  openSync,
  closeSync,
  fstatSync,
  constants,
  mkdtempSync,
  mkdirSync,
  chmodSync,
  rmSync,
} from "node:fs";
import { WebSocketServer, createWebSocketStream } from "ws";
import { securityResult, peerKey } from "./external-vnc.js";

const sign = (key, data) =>
  createHmac("sha256", key)
    .update("zeta-display:" + data)
    .digest();
export function issue(key, region, sid, user, grant, now = Date.now()) {
  const data = Buffer.from(
    JSON.stringify({
      region,
      sid,
      user,
      grant,
      nonce: randomUUID(),
      expires: now + 60000,
    }),
  ).toString("base64url");
  return data + "." + sign(key, data).toString("base64url");
}

export function verifier(key, region) {
  const used = new Map();
  return (ticket, lookup, now = Date.now()) => {
    if (typeof ticket !== "string" || ticket.length > 1024) return;
    const [data, mac, ...rest] = ticket.split(".");
    if (
      rest.length ||
      !mac ||
      !/^[-_a-zA-Z0-9]{43}$/.test(mac) ||
      !timingSafeEqual(
        Buffer.from(sign(key, data).toString("base64url")),
        Buffer.from(mac),
      )
    )
      return;
    const claim = JSON.parse(Buffer.from(data, "base64url"));
    const session = lookup(claim.sid);
    if (
      claim.region !== region ||
      !(claim.expires > now && claim.expires <= now + 60000) ||
      !session ||
      session.user !== claim.user ||
      !session.grants.includes(claim.grant)
    )
      return;
    for (const [nonce, until] of used) if (until <= now) used.delete(nonce);
    if (used.size >= 10000 || used.has(claim.nonce)) return;
    used.set(claim.nonce, claim.expires);
    return claim;
  };
}

// A private parent prevents other host users reaching the writable child.
// Only the agent constructs mount paths, never the controller or the browser.
export function displayDir(root = "/dev/shm") {
  const dir = mkdtempSync(root + "/view-");
  const path = dir + "/rfb";
  mkdirSync(path);
  chmodSync(path, 0o777);
  return {
    path,
    mount: ["--init", "-v", path + ":/rfb"],
    close() {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
export function dial(path) {
  // Linux O_PATH pins the socket inode even if the container replaces the path.
  const fd = openSync(path + "/sock", 0x200000 | constants.O_NOFOLLOW);
  try {
    if (!fstatSync(fd).isSocket()) throw Error("RFB unavailable");
    return createConnection("/proc/self/fd/" + fd);
  } finally {
    closeSync(fd);
  }
}
export function bridge(a, b, auth = false) {
  const close = () => {
    a.destroy();
    b.destroy();
  };
  for (const s of [a, b]) {
    s.on("error", close);
    s.once("close", close);
  }
  if (auth) {
    const deadline = setTimeout(close, 10000);
    const observe = securityResult((ok) => {
      clearTimeout(deadline);
      if (!ok) close();
    });
    b.on("data", observe);
    a.once("close", () => clearTimeout(deadline));
  }
  a.pipe(b);
  b.pipe(a);
}
export function gateway({ key, region, origin, lookup }) {
  const verify = verifier(key, region);
  const ips = new Map();
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 256 * 1024,
    perMessageDeflate: false,
  });
  const server = createServer({ headersTimeout: 5000 }, (_, res) =>
    res.writeHead(404).end(),
  );
  server.on("connection", (s) => s.setTimeout(5000, () => s.destroy()));
  server.on("upgrade", (req, s, head) => {
    s.on("error", () => s.destroy());
    try {
      if (req.url !== "/vnc" || req.headers.origin !== origin)
        return s.destroy();
      const ip = peerKey(req.headers["x-real-ip"] || s.remoteAddress);
      const [proto, ticket, ...extra] = (
        req.headers["sec-websocket-protocol"] || ""
      ).split(/,\s*/);
      if (proto !== "binary" || extra.length || (ips.get(ip) || 0) >= 12)
        return s.destroy();
      const c = verify(ticket, lookup);
      if (!c) return s.destroy();
      const target = lookup(c.sid);
      if (target.clients.size >= 4) return s.destroy();
      s.setTimeout(0);
      wss.handleUpgrade(req, s, head, (ws) => {
        const stream = createWebSocketStream(ws);
        stream.grant = c.grant;
        ips.set(ip, (ips.get(ip) || 0) + 1);
        target.clients.add(stream);
        const ping = setInterval(() => ws.ping(), 25000);
        ws.on("error", () => ws.terminate());
        ws.once("close", () => {
          clearInterval(ping);
          target.clients.delete(stream);
          if (ips.get(ip) === 1) ips.delete(ip);
          else ips.set(ip, ips.get(ip) - 1);
        });
        try {
          bridge(stream, target.connect(), true);
        } catch {
          ws.terminate();
        }
      });
    } catch {
      s.destroy();
    }
  });
  return server;
}
