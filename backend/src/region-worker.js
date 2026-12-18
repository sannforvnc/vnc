import { register, startGateway, update, openRelay } from "./worker-display.js";
import { vitals } from "./vitals.js";
import { verifyEgress } from "./egress.js";
import { spawn } from "node:child_process";
import { available, throughput } from "./capacity.js";
import { WebSocket } from "ws";
import { workerAllows } from "./docker-command.js";
import {
  binaryVersion,
  decodeBytes,
  maxPayload,
  send,
  sendBytes,
  workerPath,
} from "./worker-wire.js";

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

function failCommand(socket, id, binary) {
  sendBytes(
    socket,
    "stderr",
    id,
    Buffer.from("Operasi Docker ditolak."),
    binary,
  );
  send(socket, ["close", id, 1]);
}

const direct = startGateway();
const location = await detectLocation();
function connect() {
  const socket = new WebSocket(url, {
    headers,
    maxPayload,
    handshakeTimeout: 5000,
  });
  const running = new Map();
  let binary = false,
    checking = false;
  const configured = process.env.GAME_NETWORK === "restricted";
  const state = async () => {
    if (checking) return;
    checking = true;
    try {
      const restricted = configured && (await verifyEgress());
      send(socket, [
        "status",
        available(),
        location,
        restricted,
        { ...vitals(), traffic: throughput() },
        binaryVersion,
        configured,
        1,
        direct,
        process.env.VNC_EXTERNAL_MODE === "public"
          ? process.env.VNC_PUBLIC_HOST || true
          : false,
      ]);
    } catch {
      // A missing sample should not restart running sessions.
    } finally {
      checking = false;
    }
  };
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
  socket.on("message", (raw, isBinary) => {
    let type, id, data;
    if (isBinary) {
      const frame = binary && decodeBytes(raw);
      if (!frame || frame.type !== "stdin") return socket.terminate();
      ({ type, id, data } = frame);
    } else {
      try {
        [type, id, data] = JSON.parse(raw);
      } catch {
        return socket.terminate();
      }
      if (type === "binary" && id === binaryVersion) {
        binary = true;
        return;
      }
    }
    if (type === "policy") return update(socket, id, data);
    if (type === "display") return openRelay(url, id, data);
    if (!Number.isSafeInteger(id) || id < 1) return socket.terminate();
    const p = running.get(id);
    if (type === "open") {
      if (p || running.size >= 128 || !workerAllows(data))
        return failCommand(socket, id, binary);
      const display =
        data[0] === "run" && data[1] === "-i"
          ? register(data[3].slice(5))
          : null;
      const child =
        data[0] === "run" && data[5] === "zeta-game"
          ? spawn(process.execPath, ["backend/src/checked-run.js", ...data], {
              env: { ...process.env, ZETA_DISPLAY: display.mount[2] },
            })
          : spawn(
              "docker",
              display
                ? [...data.slice(0, 4), ...display.mount, ...data.slice(4)]
                : data,
            );
      child.once("close", () => display?.close());
      running.set(id, child);
      child.stdin.on("error", () => {});
      child.on("error", () =>
        sendBytes(
          socket,
          "stderr",
          id,
          Buffer.from("Docker tidak tersedia."),
          binary,
        ),
      );
      child.stdout.on("data", (b) =>
        sendBytes(socket, "stdout", id, b, binary),
      );
      child.stderr.on("data", (b) =>
        sendBytes(socket, "stderr", id, b, binary),
      );
      child.on("close", (code) => {
        running.delete(id);
        send(socket, ["close", id, code ?? 1]);
      });
    } else if (
      p &&
      type === "stdin" &&
      (Buffer.isBuffer(data) ||
        (typeof data === "string" && data.length <= 44000))
    ) {
      if (p.stdin.writableLength > 1024 * 1024) p.kill();
      else
        p.stdin.write(
          Buffer.isBuffer(data) ? data : Buffer.from(data, "base64"),
        );
    } else if (p && type === "end") p.stdin.end();
    else if (p && type === "kill") p.kill();
  });
}
connect();
