import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { WebSocketServer } from "ws";
import { binaryVersion, decodeBytes, sendBytes } from "./src/worker-wire.js";

test(
  "worker reports actual firewall readiness and exchanges legacy and binary data",
  { timeout: 10000 },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "worker-relay-"));
    const docker = join(dir, "docker");
    writeFileSync(docker, "#!/bin/sh\nexec cat\n");
    chmodSync(docker, 0o755);
    const preload = join(dir, "preload.mjs");
    writeFileSync(
      preload,
      `import net from 'node:net';
    import {syncBuiltinESMExports} from 'node:module';
    const connect = net.createConnection;
    net.createConnection = (path, ...args) => connect(path === '/run/zeta-egress.sock' ? ${JSON.stringify(join(dir, "missing.sock"))} : path, ...args);
    syncBuiltinESMExports();
    globalThis.fetch = () => Promise.reject(Error('no metadata for fixture'));`,
    );
    const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
    await once(server, "listening");
    const connected = once(server, "connection");
    const child = spawn(
      process.execPath,
      ["--import", preload, "backend/src/region-worker.js"],
      {
        env: {
          PATH: dir + ":" + process.env.PATH,
          ZETA_CONTROL_URL: "http://127.0.0.1:" + server.address().port,
          ZETA_WORKER_KEY: "test-only",
          ZETA_REGION_ID: randomUUID(),
          GAME_NETWORK: "restricted",
        },
        stdio: "ignore",
      },
    );
    t.after(async () => {
      child.kill();
      for (const socket of server.clients) socket.terminate();
      await new Promise((resolve) => server.close(resolve));
      rmSync(dir, { recursive: true, force: true });
    });
    const [ws] = await connected;
    const [status] = await once(ws, "message");
    const msg = JSON.parse(status);
    assert.equal(msg[0], "status");
    assert.equal(msg[3], false);
    assert.equal(msg[5], binaryVersion);
    assert.equal(msg[6], true);
    const open = [
      "exec",
      "-i",
      "zeta-" + randomUUID(),
      "socat",
      "-",
      "TCP:127.0.0.1:5900",
    ];
    ws.send(JSON.stringify(["open", 1, open]));
    const legacy = once(ws, "message");
    sendBytes(ws, "stdin", 1, Buffer.from("legacy"));
    const [legacyData, legacyBinary] = await legacy;
    assert.equal(legacyBinary, false);
    assert.deepEqual(JSON.parse(legacyData), [
      "stdout",
      1,
      Buffer.from("legacy").toString("base64"),
    ]);

    ws.send(JSON.stringify(["binary", binaryVersion]));
    const bytes = randomBytes(1200);
    const binary = once(ws, "message");
    sendBytes(ws, "stdin", 1, bytes, true);
    const [data, isBinary] = await binary;
    assert(isBinary);
    assert.deepEqual(decodeBytes(data), { type: "stdout", id: 1, data: bytes });
    ws.send(JSON.stringify(["end", 1]));
    assert.deepEqual(JSON.parse((await once(ws, "message"))[0]), [
      "close",
      1,
      0,
    ]);
  },
);
