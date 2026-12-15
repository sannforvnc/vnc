import { vitals } from "./vitals.js";
import { networkReady } from "./egress.js";
import { spawn } from "node:child_process";
import { freemem } from "node:os";
import { WebSocket } from "ws";
import { workerAllows } from "./docker-command.js";
import { maxPayload, send, sendBytes, workerPath } from "./worker-wire.js";

const url = new URL(process.env.ZETA_CONTROL_URL);
if (
  url.protocol !== "https:" &&
  !(url.protocol === "http:" && url.hostname === "127.0.0.1")
)
  throw new Error("ZETA_CONTROL_URL harus HTTPS");
url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
url.pathname = workerPath;
url.search = "";
const headers = {
  Authorization: "Bearer " + process.env.ZETA_WORKER_KEY,
  "X-Zeta-Invite": process.env.ZETA_WORKER_INVITE || "",
  "X-Zeta-Region": process.env.ZETA_REGION_ID,
};

// A short, read-only request on the VPS; hosts without this metadata can use a label set by admin.
async function detectLocation() {
  const base = "http://169.254.169.254";
  const read = async (path, options) => {
    const res = await fetch(base + path, {
      ...options,
      redirect: "error",
      signal: AbortSignal.timeout(800),
    });
    if (!res.ok) throw Error("No metadata");
    const text = (await res.text()).trim();
    if (text.length > 200) throw Error("Metadata too long");
    return text;
  };
  try {
    return "DigitalOcean " + (await read("/metadata/v1/region"));
  } catch {}
  try {
    const token = await read("/latest/api/token", {
      method: "PUT",
      headers: { "X-aws-ec2-metadata-token-ttl-seconds": "60" },
    });
    return (
      "AWS " +
      (await read("/latest/meta-data/placement/region", {
        headers: { "X-aws-ec2-metadata-token": token },
      }))
    );
  } catch {
    return null;
  }
}

function failCommand(socket, id) {
  sendBytes(socket, "stderr", id, Buffer.from("Operasi Docker ditolak."));
  send(socket, ["close", id, 1]);
}

await networkReady();
const location = await detectLocation();
function connect() {
  const socket = new WebSocket(url, {
    headers,
    maxPayload,
    handshakeTimeout: 5000,
  });
  const running = new Map();
  const state = () =>
    send(socket, [
      "status",
      freemem(),
      location,
      process.env.GAME_NETWORK === "restricted",
      vitals(),
    ]);
  const timer = setInterval(state, 10000);
  let alive = Date.now();
  const watchdog = setInterval(() => {
    if (Date.now() - alive > 45000) socket.terminate();
  }, 10000);
  socket.on("ping", () => {
    alive = Date.now();
  });
  socket.on("open", state);
  socket.on("error", () => {});
  socket.on("close", () => {
    clearInterval(timer);
    clearInterval(watchdog);
    for (const p of running.values()) p.kill();
    setTimeout(connect, 3000);
  });
  socket.on("message", (raw) => {
    let type, id, data;
    try {
      [type, id, data] = JSON.parse(raw);
    } catch {
      return socket.terminate();
    }
    if (!Number.isSafeInteger(id) || id < 1) return socket.terminate();
    const p = running.get(id);
    if (type === "open") {
      if (p || running.size >= 128 || !workerAllows(data))
        return failCommand(socket, id);
      const child =
        data[0] === "run" && data[5] === "zeta-game"
          ? spawn(process.execPath, ["backend/src/checked-run.js", ...data])
          : spawn("docker", data);
      running.set(id, child);
      child.stdin.on("error", () => {});
      child.on("error", () =>
        sendBytes(socket, "stderr", id, Buffer.from("Docker tidak tersedia.")),
      );
      child.stdout.on("data", (b) => sendBytes(socket, "stdout", id, b));
      child.stderr.on("data", (b) => sendBytes(socket, "stderr", id, b));
      child.on("close", (code) => {
        running.delete(id);
        send(socket, ["close", id, code ?? 1]);
      });
    } else if (
      p &&
      type === "stdin" &&
      typeof data === "string" &&
      data.length <= 44000
    ) {
      if (p.stdin.writableLength > 1024 * 1024) p.kill();
      else p.stdin.write(Buffer.from(data, "base64"));
    } else if (p && type === "end") p.stdin.end();
    else if (p && type === "kill") p.kill();
  });
}
connect();
