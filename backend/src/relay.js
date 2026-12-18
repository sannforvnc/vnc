import { randomBytes } from "node:crypto";
import { WebSocketServer, createWebSocketStream } from "ws";
import { send, workerPath } from "./worker-wire.js";
import { bridge } from "./display.js";
export const relayPath = workerPath + "/display";
const pending = new Map();
let total = 0;
export function relay(peer, id, client) {
  if (total >= 64 || peer.viewers >= 16) return client.destroy();
  const secret = randomBytes(32).toString("hex");
  total++;
  peer.viewers++;
  const timer = setTimeout(() => client.destroy(), 8000);
  client.on("error", () => client.destroy());
  client.once("close", () => {
    clearTimeout(timer);
    pending.delete(secret);
    total--;
    peer.viewers--;
  });
  pending.set(secret, (ws) => {
    clearTimeout(timer);
    const stream = createWebSocketStream(ws);
    if (client.observeRfb) stream.on("data", client.observeRfb);
    bridge(client, stream);
  });
  send(peer.socket, ["display", id, secret]);
}
export function upgradeRelay(server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
  server.on("upgrade", (req, s, head) => {
    if (req.url !== relayPath) return;
    s.on("error", () => s.destroy());
    const secret = req.headers["x-zeta-display"];
    const connect = pending.get(secret);
    if (
      !connect ||
      (process.env.NODE_ENV === "production" &&
        req.headers["x-forwarded-proto"] !== "https")
    )
      return s.destroy();
    pending.delete(secret);
    wss.handleUpgrade(req, s, head, connect);
  });
}
