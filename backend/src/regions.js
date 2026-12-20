import { suggestion, measured } from "./capacity.js";
import { planLabel } from "./vps/public.js";
import { upgradeRelay, relay } from "./relay.js";
import { issue } from "./display.js";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { PassThrough, Writable } from "node:stream";
import { isIP } from "node:net";
import { WebSocketServer } from "ws";
import { check, query } from "./db.js";
import {
  binaryVersion,
  decodeBytes,
  maxPayload,
  send,
  sendBytes,
  workerPath,
} from "./worker-wire.js";

const hash = (s) => createHash("sha256").update(s).digest("hex");
const tokenPattern = /^[0-9a-f]{64}$/;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const peers = new Map();

export async function createRegion(name, limit) {
  const token = randomBytes(32).toString("hex");
  const id = randomUUID();
  await query(
    "insert into emulator_regions(id,name,max_instances,invite_hash,invite_expires) values($1,$2,$3,$4,now()+interval '2 hours')",
    [id, name, limit, hash(token)],
  );
  return { id, token };
}

export async function renewInvite(id) {
  const token = randomBytes(32).toString("hex");
  const [region] = await query(
    "update emulator_regions set invite_hash=$2, invite_expires=now()+interval '2 hours' where id=$1 and worker_hash is null returning id",
    [id, hash(token)],
  );
  check(region, "Region belum terdaftar atau sudah terhubung.", 409);
  return { id, token };
}

export async function listRegions(admin = false) {
  const rows =
    await query(`select id,name,max_instances,(select count(*)::int from emulator_instances i where i.region_id=emulator_regions.id and i.ended is null) used, draining,gateway_host,provider_note,provision is not null as managed, detected_location,
    host(detected_ip) as detected_ip, worker_hash is not null as enrolled from emulator_regions order by name`);
  if (admin)
    return rows.map((r) => {
      const h = regionHealth(r.id);
      return {
        ...r,
        online: !!h,
        suggested: suggestion(h, r.used),
        history: peers.get(r.id)?.history,
        free: h?.free,
        cpu: h?.cpu,
        load: h?.load,
        ram: h?.ram,
        direct: !!h?.direct,
        lag: h?.lag ?? null,
        network: h?.network ?? null,
      };
    });
  return rows
    .filter((r) => !r.draining && regionHealth(r.id))
    .map(({ id, name }) => ({ id, name: planLabel(name, "Region") }));
}

export function regionHealth(id) {
  const peer = peers.get(id);
  return (
    peer &&
    peer.socket.readyState === 1 &&
    Date.now() - peer.lastStatus < 35000 &&
    peer.health
  );
}

export function upgradeWorkers(server) {
  upgradeRelay(server);
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload,
    perMessageDeflate: false,
  });
  const heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
      if (!socket.alive) socket.terminate();
      else {
        socket.alive = false;
        socket.tick = Date.now();
        socket.ping();
      }
    }
  }, 15000);
  heartbeat.unref();
  server.on("close", () => {
    clearInterval(heartbeat);
    wss.close();
  });
  server.on("upgrade", async (req, socket, head) => {
    if (req.url !== workerPath) return;
    socket.on("error", () => socket.destroy());
    try {
      const id = req.headers["x-zeta-region"],
        key = req.headers.authorization?.slice(7),
        invite = req.headers["x-zeta-invite"];
      if (
        typeof id !== "string" ||
        !uuid.test(id) ||
        !tokenPattern.test(key ?? "") ||
        !req.headers.authorization?.startsWith("Bearer ") ||
        peers.has(id) ||
        (process.env.NODE_ENV === "production" &&
          req.headers["x-forwarded-proto"] !== "https")
      )
        return socket.end(
          "HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n",
        );
      const [known] = await query(
        "select id from emulator_regions where id=$1 and worker_hash=$2",
        [id, hash(key)],
      );
      if (!known) {
        if (typeof invite !== "string" || !tokenPattern.test(invite))
          return socket.destroy();
        const [paired] = await query(
          `update emulator_regions set worker_hash=$2,invite_hash=null,invite_expires=null
           where id=$1 and worker_hash is null and invite_hash=$3 and invite_expires>now() returning id`,
          [id, hash(key), hash(invite)],
        );
        if (!paired)
          return socket.end(
            "HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n",
          );
      }
      if (peers.has(id)) return socket.destroy();
      const remote = socket.remoteAddress;
      const forward = req.headers["x-forwarded-for"];
      const ip =
        process.env.NODE_ENV === "production" &&
        ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(remote) &&
        typeof forward === "string" &&
        isIP(forward)
          ? forward
          : remote;
      wss.handleUpgrade(req, socket, head, (ws) => attach(id, ws, ip, key));
    } catch {
      socket.destroy();
    }
  });
}

function attach(id, socket, ip, key) {
  const processes = new Map();
  const peer = {
    socket,
    key,
    history: [],
    viewers: 0,
    ports: new Map(),
    processes,
    next: 0,
    lastStatus: 0,
  };
  peers.set(id, peer);
  socket.alive = true;
  socket.on("pong", () => {
    if (socket.tick) peer.lag = Date.now() - socket.tick;
    socket.alive = true;
  });
  socket.on("error", () => socket.terminate());
  socket.on("close", () => {
    peers.delete(id);
    for (const p of [...processes.values()]) p.finish(1);
  });
  let recordedLocation;
  socket.on("message", async (raw, isBinary) => {
    let type, ref, data, msg;
    if (isBinary) {
      const frame = peer.binary && decodeBytes(raw);
      if (!frame || frame.type === "stdin") return socket.terminate();
      ({ type, id: ref, data } = frame);
    } else {
      try {
        msg = JSON.parse(raw);
      } catch {
        return socket.terminate();
      }
      if (!Array.isArray(msg)) return socket.terminate();
      [type, ref, data] = msg;
    }
    if (type === "status" && Number.isSafeInteger(ref) && ref >= 0) {
      const location =
        typeof data === "string" && /^[a-zA-Z0-9 ._-]{1,80}$/.test(data)
          ? data
          : null;
      if (!peer.binary && msg[5] === binaryVersion) {
        send(socket, ["binary", binaryVersion]);
        peer.binary = true;
      }
      peer.lastStatus = Date.now();
      peer.health = {
        ...msg[4],
        ...peer.samples,
        display: msg[7] === 1,
        direct: msg[8] === true,
        publicVnc: msg[9] === true || typeof msg[9] === "string",
        publicHost: typeof msg[9] === "string" ? msg[9] : null,
        lag: peer.lag,
        free: ref,
        restricted: msg[3] === true,
        network:
          typeof msg[6] === "boolean"
            ? msg[3] === true
              ? "ready"
              : msg[6]
                ? "blocked"
                : "off"
            : null,
      };
      const h = peer.health;
      if (
        !peer.history.length ||
        Date.now() - peer.history.at(-1).time >= 9000
      ) {
        peer.history.push({
          time: Date.now(),
          load: +h.load || 0,
          ram: Math.max(0, Math.round((h.ram - h.free) / 1048576)),
          traffic: Math.max(0, Math.round(h.traffic / 1024) || 0),
        });
        if (peer.history.length > 60) peer.history.shift();
      }
      if (location !== recordedLocation) {
        recordedLocation = location;
        await query(
          "update emulator_regions set detected_ip=$2,detected_location=$3 where id=$1",
          [id, isIP(ip) ? ip : null, location],
        ).catch(() => {});
      }
      return;
    }
    if (
      type === "port" &&
      uuid.test(ref) &&
      Number.isInteger(data) &&
      data >= 1024 &&
      data < 65536
    ) {
      peer.ports.set(ref, data);
      return;
    }
    const p = processes.get(ref);
    if (!p) return;
    if (type === "close") p.finish(Number.isInteger(data) ? data : 1);
    else if (
      (type === "stdout" || type === "stderr") &&
      (Buffer.isBuffer(data) ||
        (typeof data === "string" && data.length <= 44000))
    ) {
      if (p[type].readableLength > 1024 * 1024) p.kill();
      else
        p[type].write(
          Buffer.isBuffer(data) ? data : Buffer.from(data, "base64"),
        );
    }
  });
}

export function remoteSpawn(region, args) {
  const peer = peers.get(region);
  check(
    regionHealth(region) && peer.processes.size < 128,
    "Region tidak terhubung atau sedang sibuk.",
    503,
  );
  const id = ++peer.next,
    socket = peer.socket;
  const p = new EventEmitter();
  p.stdout = new PassThrough();
  p.stderr = new PassThrough();
  p.stdin = new Writable({
    write(chunk, enc, cb) {
      sendBytes(socket, "stdin", id, chunk, peer.binary);
      cb();
    },
    final(cb) {
      send(socket, ["end", id]);
      cb();
    },
  });
  p.finish = (code) => {
    if (!peer.processes.delete(id)) return;
    p.stdout.end();
    p.stderr.end();
    p.stdin.destroy();
    p.emit("close", code);
  };
  p.kill = () => {
    send(socket, ["kill", id]);
    p.finish(1);
  };
  peer.processes.set(id, p);
  send(socket, ["open", id, args]);
  return p;
}

export function showRelay(region, id, client) {
  relay(peers.get(region), id, client);
}
export function policy(region, id, data) {
  const peer = peers.get(region);
  if (!peer?.health?.display) return;
  if (!data) peer.ports.delete(id);
  send(peer.socket, ["policy", id, data]);
  return peer.ports.get(id);
}
export function ticket(region, id, user, grant, host) {
  const peer = peers.get(region);
  if (host && peer?.health?.direct)
    return {
      url: "wss://" + host + "/vnc",
      ticket: issue(peer.key, region, id, user, grant),
    };
}

export function sampleWorker(id, stats) {
  const peer = peers.get(id);
  if (peer) peer.samples = measured(stats);
}
