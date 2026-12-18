import { modern, loopback } from "./bench-relay.mjs";
import { execFileSync, spawn } from "node:child_process";
import { randomUUID, randomBytes, createCipheriv } from "node:crypto";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { WebSocket, createWebSocketStream } from "ws";
import { offlineLimits } from "../backend/src/docker-command.js";

const docker = (...args) =>
  execFileSync("docker", args, { encoding: "utf8" }).trim();
const count = Number(process.argv[2] || 1);
if (!Number.isInteger(count) || count < 1 || count > 100)
  throw Error("Jumlah sesi 1–100");
const dirs = [];
const names = [],
  password = randomBytes(4).toString("hex");
function cleanup() {
  for (const dir of dirs.splice(0)) dir.close();
  for (const name of names.splice(0))
    try {
      docker("rm", "-fv", name);
    } catch {}
}
process.on("exit", cleanup);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => process.exit(1));
const timer = setTimeout(() => process.exit(1), 180000);
async function probe(input, output, key) {
  let data = Buffer.alloc(0),
    received = 0;
  const iter = output[Symbol.asyncIterator]();
  async function read(n) {
    while (data.length < n) {
      const { value, done } = await iter.next();
      if (done) throw Error("RFB terputus");
      data = Buffer.concat([data, value]);
      received += value.length;
    }
    const v = data.subarray(0, n);
    data = data.subarray(n);
    return v;
  }
  const send = (b) => input.write(Buffer.from(b));
  if (!(await read(12)).toString().startsWith("RFB 003.")) throw Error("RFB");
  send("RFB 003.008\n");
  if (!(await read((await read(1))[0])).includes(2)) throw Error("VncAuth");
  send([2]);
  const k = Buffer.from(key.padEnd(8, "\0").slice(0, 8)).map((b) =>
    parseInt(b.toString(2).padStart(8, "0").split("").reverse().join(""), 2),
  );
  const cipher = createCipheriv("des-ede3", Buffer.concat([k, k, k]), null);
  send(cipher.update(await read(16)));
  if ((await read(4)).readUInt32BE()) throw Error("VncAuth");
  send([1]);
  const init = await read(24);
  await read(init.readUInt32BE(20));
  send([2, 0, 0, 1, 0, 0, 0, 0]);
  const frame = async (inc) => {
    send([3, inc, 0, 0, 0, 0, ...init.subarray(0, 4)]);
    const header = await read(4);
    if (header[0]) throw Error("Unexpected RFB event " + header[0]);
    for (let i = 0; i < header.readUInt16BE(2); i++) {
      const r = await read(12);
      if (r.readInt32BE(8) !== 0) throw Error("Expected raw");
      await read((r.readUInt16BE(4) * r.readUInt16BE(6) * init[4]) / 8);
    }
  };
  await frame(0);
  const times = [],
    start = performance.now();
  received = 0;
  for (let i = 0; i < 40; i++) {
    const t = performance.now();
    for (const down of [1, 0]) send([4, down, 0, 0, 0, 0, 0, 54]);
    await frame(1);
    times.push(performance.now() - t);
  }
  const seconds = (performance.now() - start) / 1000;
  times.sort((a, b) => a - b);
  input.destroy();
  output.destroy();
  return {
    p50_ms: +times[19].toFixed(2),
    p95_ms: +times[37].toFixed(2),
    updates_s: +(40 / seconds).toFixed(1),
    KiB_s: Math.round(received / seconds / 1024),
  };
}
if (process.env.ORBIT_WS) {
  const ws = new WebSocket(
    process.env.ORBIT_WS,
    ["binary", ...(process.env.ORBIT_TICKET ? [process.env.ORBIT_TICKET] : [])],
    {
      origin: process.env.ORBIT_ORIGIN,
      headers: process.env.ORBIT_COOKIE
        ? { Cookie: process.env.ORBIT_COOKIE }
        : {},
    },
  );
  await once(ws, "open");
  const stream = createWebSocketStream(ws);
  console.table([await probe(stream, stream, process.env.ORBIT_PASSWORD)]);
  ws.terminate();
} else {
  const jar = readFileSync("game/Orbit.jar");
  for (let i = 0; i < count; i++) {
    const name = "zeta-" + randomUUID();
    const mount = [];
    if (!process.env.BENCH_LEGACY) {
      const { register } = await import("../backend/src/worker-display.js");
      const id = name.slice(5),
        dir = register(id);
      dirs.push({ ...dir, id });
      mount.push(...dir.mount);
    }
    const child = spawn(
      "docker",
      [
        "run",
        "-i",
        "--name",
        name,
        ...offlineLimits,
        ...mount,
        ...(process.env.BENCH_JVM
          ? [
              "-e",
              "JAVA_TOOL_OPTIONS=-XX:+UseSerialGC -Xms32m -Xss512k -XX:TieredStopAtLevel=1 -XX:CICompilerCount=1 -XX:ReservedCodeCacheSize=32m -Xshare:auto",
            ]
          : []),
        "-v",
        "/save",
        process.env.ORBIT_IMAGE || "zetavnc",
        "240",
        "320",
      ],
      { stdio: ["pipe", "ignore", "inherit"] },
    );
    names.push(name);
    child.stdin.end(Buffer.concat([Buffer.from(password + "\n"), jar]));
  }
  await sleep(Math.max(14000, count * 6000));
  const sample = () =>
    names.map((n) =>
      docker(
        "exec",
        n,
        "bash",
        "-c",
        `for p in /proc/[0-9]*/stat; do cat "$p" 2>/dev/null || true; done`,
      )
        .split("\n")
        .map((l) => l.split(" ")),
    );
  const before = sample(),
    t = performance.now();
  await sleep(10000);
  const after = sample(),
    ms = performance.now() - t;
  const page = Number(execFileSync("getconf", ["PAGESIZE"]));
  const hz = Number(execFileSync("getconf", ["CLK_TCK"]));
  console.table(
    after.flatMap((rows, i) =>
      rows
        .filter((r) => before[i].some((b) => b[0] === r[0]))
        .map((r) => {
          const ticks = (a) => +a[13] + +a[14];
          return {
            session: i + 1,
            process: r[1],
            rss_KiB: (r[23] * page) / 1024,
            idle_pct: +(
              ((ticks(r) - ticks(before[i].find((b) => b[0] === r[0]))) *
                100000) /
              hz /
              ms
            ).toFixed(2),
          };
        }),
    ),
  );
  console.log("Local raw RFB");
  console.table(
    await Promise.all(
      names.map((name) => {
        const p = spawn("docker", [
          "exec",
          "-i",
          name,
          "socat",
          "-",
          "TCP:127.0.0.1:5900",
        ]);
        return probe(p.stdin, p.stdout, password);
      }),
    ),
  );
  if (dirs.length) await modern(dirs, probe, password);
  if (process.env.BENCH_LEGACY) {
    console.log("Region relay loopback");
    console.table(await loopback(names, probe, password));
  }
}

clearTimeout(timer);
cleanup();
