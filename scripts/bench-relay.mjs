// Loopback controller harness: actual worker and binary multiplexing, no live customer database.
import { WebSocketServer, WebSocket, createWebSocketStream } from "ws";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { spawn } from "node:child_process";
import {
  send,
  sendBytes,
  decodeBytes,
  workerPath,
  binaryVersion,
} from "../backend/src/worker-wire.js";

export async function loopback(names, probe, password) {
  const server = new WebSocketServer({
    host: "127.0.0.1",
    port: 0,
    path: workerPath,
  });
  await once(server, "listening");
  const incoming = once(server, "connection");
  const worker = spawn(process.execPath, ["backend/src/region-worker.js"], {
    env: {
      PATH: process.env.PATH,
      DOCKER_HOST: process.env.DOCKER_HOST,
      ZETA_REGION_ID: randomUUID(),
      ZETA_WORKER_KEY: "benchmark",
      ZETA_CONTROL_URL: "http://127.0.0.1:" + server.address().port,
    },
    stdio: "inherit",
  });
  const listeners = [];
  try {
    const [ws] = await incoming;
    const [status] = await once(ws, "message");
    if (JSON.parse(status)[5] !== binaryVersion)
      throw Error("Binary protocol required");
    send(ws, ["binary", binaryVersion]);
    const pipes = new Map();
    ws.on("message", (bytes, bin) => {
      if (bin) {
        const { type, id, data } = decodeBytes(bytes);
        if (type === "stdout") pipes.get(id)?.write(data);
      } else {
        const [type, id] = JSON.parse(bytes);
        if (type === "close") pipes.get(id)?.destroy();
      }
    });
    return await Promise.all(
      names.map(async (name, i) => {
        const id = i + 1;
        const listener = createServer((socket) => {
          pipes.set(id, socket);
          send(ws, [
            "open",
            id,
            ["exec", "-i", name, "socat", "-", "TCP:127.0.0.1:6080"],
          ]);
          socket.on("data", (b) => sendBytes(ws, "stdin", id, b, true));
          socket.on("error", () => socket.destroy());
          socket.on("close", () => send(ws, ["kill", id]));
        });
        listeners.push(listener);
        listener.listen(0, "127.0.0.1");
        await once(listener, "listening");
        const viewer = new WebSocket(
          "ws://127.0.0.1:" + listener.address().port,
          ["binary"],
        );
        await once(viewer, "open");
        const stream = createWebSocketStream(viewer);
        return probe(stream, stream, password);
      }),
    );
  } finally {
    worker.kill();
    for (const listener of listeners) listener.close();
    for (const client of server.clients) client.terminate();
    server.close();
  }
}

export async function modern(dirs, probe, password) {
  const { gateway, issue, dial } = await import("../backend/src/display.js");
  const { upgradeRelay, relay } = await import("../backend/src/relay.js");
  const { update, openRelay } =
    await import("../backend/src/worker-display.js");
  const { createServer: http } = await import("node:http");
  const { connect } = await import("node:net");
  const origin = "https://bench.invalid",
    region = randomUUID(),
    key = randomUUID();
  const rows = new Map(
    dirs.map((dir) => [
      dir.id,
      {
        user: 1,
        grants: ["bench"],
        clients: new Set(),
        connect: () => dial(dir.path),
      },
    ]),
  );
  const direct = gateway({ key, region, origin, lookup: (id) => rows.get(id) });
  direct.listen(0, "127.0.0.1");
  await once(direct, "listening");
  try {
    console.log("Gateway loopback");
    console.table(
      await Promise.all(
        dirs.map(async (dir) => {
          const client = new WebSocket(
            "ws://127.0.0.1:" + direct.address().port + "/vnc",
            ["binary", issue(key, region, dir.id, 1, "bench")],
            { origin },
          );
          await once(client, "open");
          const stream = createWebSocketStream(client);
          return probe(stream, stream, password);
        }),
      ),
    );
  } finally {
    direct.close();
  }
  const control = http();
  upgradeRelay(control);
  control.listen(0, "127.0.0.1");
  await once(control, "listening");
  const peer = {
    viewers: 0,
    socket: {
      readyState: 1,
      send(raw) {
        const [, id, secret] = JSON.parse(raw);
        openRelay("ws://127.0.0.1:" + control.address().port, id, secret);
      },
    },
  };
  try {
    console.log("Relay loopback");
    console.table(
      await Promise.all(
        dirs.map(async (dir) => {
          update(null, dir.id, { grants: [] });
          const listener = createServer((s) => relay(peer, dir.id, s));
          listener.listen(0, "127.0.0.1");
          await once(listener, "listening");
          const client = connect(
            listener.address().port,
            "127.0.0.1",
          ).setNoDelay();
          try {
            return await probe(client, client, password);
          } finally {
            listener.close();
          }
        }),
      ),
    );
  } finally {
    control.close();
  }
}
