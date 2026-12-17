import { createHash } from "node:crypto";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomBytes, randomUUID } from "node:crypto";
import { freemem } from "node:os";
import { createServer } from "node:net";
import { query, check, tx } from "./db.js";
import { networkReady, diagnosis, observeOutput } from "./egress.js";
import { gameLimits, offlineLimits } from "./docker-command.js";
import { regionHealth, remoteSpawn } from "./regions.js";
import { workerPath } from "./worker-wire.js";
import { peerPredicate, ipStatus } from "./public-ips.js";
import {
  afkSchema,
  checkSlots,
  agentChannel,
  supervise,
  paused,
} from "./afk.js";
import {
  externalConfig,
  listenPublicVnc,
  validVpnPeer,
  listenExternalVnc,
} from "./external-vnc.js";
const localDocker = async (...args) =>
  (
    await promisify(execFile)("docker", args, {
      timeout: 20000,
      maxBuffer: 1024 * 1024,
    })
  ).stdout.trim();
const live = new Map(),
  name = (id) => "zeta-" + id;
export const quota = `select s.*,s.slots+coalesce((select sum(slots) from subscription_sessions where uid=s.uid and expires>now()),0)::int as quota from subscriptions s join users u on u.id=s.uid where s.uid=$1 and not u.suspended and s.expires>now()`;
export const sessionDiagnosis = (id) => diagnosis(live.get(id));
export function spawnDocker(region, args, options) {
  return region ? remoteSpawn(region, args) : spawn("docker", args, options);
}
async function dockerAt(region, ...args) {
  if (!region) return localDocker(...args);
  const p = spawnDocker(region, args);
  return new Promise((resolve, reject) => {
    let stdout = "",
      stderr = "";
    const timer = setTimeout(() => p.kill(), 20000);
    for (const [stream, collect] of [
      [
        p.stdout,
        (c) => {
          stdout += c;
        },
      ],
      [
        p.stderr,
        (c) => {
          stderr += c;
        },
      ],
    ])
      stream.on("data", (b) => {
        collect(b);
        if (stdout.length + stderr.length > 1024 * 1024) p.kill();
      });
    p.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(stdout.trim());
      else
        reject(
          Object.assign(Error("Operasi Docker regional gagal"), {
            stdout,
            stderr,
          }),
        );
    });
  });
}
function pipe(id, socket, port) {
  const p = spawnDocker(live.get(id)?.region, [
    "exec",
    "-i",
    name(id),
    "socat",
    "-",
    `TCP:127.0.0.1:${port}`,
  ]);
  p.on("error", () => socket.destroy());
  p.stdin.on("error", () => socket.destroy());
  p.on("close", () => socket.destroy());
  socket
    .on("error", () => socket.destroy())
    .on("close", () => {
      p.kill();
      live.get(id)?.clients.delete(socket);
    });
  live.get(id)?.clients.add(socket);
  if (socket.observeRfb) p.stdout.on("data", socket.observeRfb);
  p.stdout.pipe(socket);
  return p.stdin;
}
async function removeContainer(id, region) {
  const item = live.get(id);
  if (item) {
    item.closed = true;
    clearTimeout(item.timer);
    item.vpnGeneration++;
    item.agent?.close();
  }
  item?.server?.close();
  item?.externalServer?.close();
  for (const s of item?.clients || []) s.destroy();
  try {
    await dockerAt(region, "rm", "-f", name(id));
  } catch (e) {
    if (!e.stderr?.includes("No such container")) throw e;
  }
  live.delete(id);
}
export async function stop(id, state = "Stopped") {
  const [row] = await query(
    "select region_id from emulator_instances where id=$1",
    [id],
  );
  check(row, "Sesi tidak ditemukan", 404);
  await removeContainer(id, row.region_id);
  await query("delete from session_vnc_ips where instance=$1", [id]);
  await query(
    "update emulator_instances set state=$2,ended=now() where id=$1",
    [id, state],
  );
}
export async function deleteSession(id) {
  const removed = await tx(async (q) => {
    // Serialize with restarts, RMS operations and other deletion requests.
    const [row] = await q(
      "select state,region_id from emulator_instances where id=$1 for update",
      [id],
    );
    check(row, "Sesi tidak ditemukan", 404);
    check(
      row.state !== "Starting",
      "Tunggu hingga emulator selesai dimulai",
      409,
    );
    try {
      await removeContainer(id, row.region_id);
    } catch {
      return false;
    }
    try {
      await dockerAt(row.region_id, "volume", "rm", name(id));
    } catch (error) {
      if (!error.stderr?.includes("no such volume")) {
        // The container is gone. Keep a visible, retryable row and disable recovery.
        await q(
          "update emulator_instances set ended=coalesce(ended,now()),state='Error',recover=false where id=$1",
          [id],
        );
        return false;
      }
    }
    await q("delete from vnc_connections where instance=$1", [id]);
    await q("delete from resource_usage where instance=$1", [id]);
    await q("delete from saves where instance=$1", [id]);
    await q("delete from emulator_instances where id=$1", [id]);
    return true;
  });
  check(
    removed,
    "Pembersihan Docker belum selesai. Coba hapus sesi lagi.",
    503,
  );
  return { ok: true };
}
export async function reserveSession(
  uid,
  game,
  profile,
  previous,
  {
    creator = null,
    adminOwner = null,
    template = false,
    templateProfile = null,
    region = null,
    afk,
  } = {},
) {
  const id = previous || randomUUID();
  return tx(async (q) => {
    await q("select pg_advisory_xact_lock(8123)");
    const [existing] = previous
      ? await q(
          "select * from emulator_instances where id=$1 and uid is not distinct from $2::int and admin_owner is not distinct from $3::int and ended is not null for update",
          [id, uid, adminOwner],
        )
      : [];
    check(!previous || existing, "Sesi tidak tersedia", 409);
    if (adminOwner)
      check(
        (
          await q(
            "select a.id from admins a join roles r on r.name=a.role where a.id=$1 and '*'=any(r.permissions)",
            [adminOwner],
          )
        ).length,
        "Akun admin tidak tersedia",
      );
    else
      check(
        (await q("select id from users where id=$1 and not suspended", [uid]))
          .length,
        "Pelanggan tidak aktif",
        409,
      );

    const runs = await q(
      "select uid,created_by_admin,region_id from emulator_instances where ended is null",
    );
    if (!(existing?.created_by_admin || (!previous && creator))) {
      const [s] = await q(quota, [uid]);
      check(s, "Paket belum aktif atau sudah kedaluwarsa.", 409);
      check(
        runs.filter((r) => r.uid === uid && !r.created_by_admin).length <
          s.quota,
        "Kuota sesi paket penuh. Hentikan sesi aktif atau pilih paket dengan lebih banyak slot.",
        409,
      );
    }
    const config = afkSchema.parse(existing?.afk ?? afk ?? { mode: "normal" });
    if (!creator || !uid) await checkSlots(q, uid, id, config);
    const target = existing ? existing.region_id : region;
    let capacity = Number(process.env.MAX_INSTANCES || 5);
    let memory = freemem();
    if (target) {
      const [node] = await q(
        "select max_instances from emulator_regions where id=$1",
        [target],
      );
      const health = regionHealth(target);
      check(node && health, "Region tidak tersedia. Pilih region lain.", 503);
      capacity = node.max_instances;
      memory = health.free;
    }
    check(
      memory > 700 * 1024 ** 2 &&
        runs.filter((r) => r.region_id === target).length < capacity,
      "Kapasitas server tidak cukup",
      503,
    );
    if (existing) {
      check(
        (
          await q(
            "select g.id from game_versions v join games g on g.id=v.game where v.id=$1 and g.active",
            [existing.version],
          )
        ).length,
        "Game tidak tersedia",
        409,
      );
      return (
        await q(
          `update emulator_instances i set ended=null,started=now(),state='Starting',
           profile=p.name,width=p.width,height=p.height from emulator_profiles p
           where i.id=$1 and p.name=coalesce($2,i.profile) returning i.*`,
          [id, profile],
        )
      )[0];
    }
    const [row] = await q(
      `insert into emulator_instances(id,uid,version,profile,width,height,state,created_by_admin,admin_owner,region_id)
       select $1,$2,g.current_id,p.name,p.width,p.height,'Starting',$5,$6,$8
       from games g
       join game_versions v on v.id=g.current_id and v.game=g.id
       join game_files f on f.version=v.id
       join emulator_profiles p on p.name=coalesce($3,case when $7 then g.template_profile end)
       where g.id=$4 and g.active and (g.owner is null or (not $7 and g.owner=$2)) returning *`,
      [
        id,
        uid,
        template ? templateProfile : profile,
        game,
        creator,
        adminOwner,
        template,
        target,
      ],
    );
    check(
      row,
      template ? "Template tidak tersedia" : "Game atau profil tidak tersedia",
      409,
    );
    await q("update emulator_instances set afk=$2 where id=$1", [id, config]);
    return { ...row, afk: config };
  });
}
export async function launch(uid, game, profile, previous, options) {
  const row = await reserveSession(uid, game, profile, previous, options);
  check(row, "Profil perangkat tidak tersedia", 409);
  const { id } = row;
  const item = {
    uid,
    region: row.region_id,
    vpnGeneration: 0,
    afk: afkSchema.parse(row.afk),
    adminOwner: row.admin_owner,
    activity: row.activity,
    missing: 0,
    agent: agentChannel(() =>
      spawnDocker(row.region_id, [
        "exec",
        "-i",
        name(id),
        "socat",
        "-",
        "TCP:127.0.0.1:5901",
      ]),
    ),
    key: randomBytes(6).toString("base64url"),
    clients: new Set(),
  };
  live.set(id, item);
  try {
    const [{ jar, needs_network }] = await query(
      "select f.jar,g.needs_network from game_files f join game_versions v on v.id=f.version join games g on g.id=v.game where f.version=$1",
      [row.version],
    );
    item.requested = needs_network;
    item.onlineAllowed =
      needs_network &&
      process.env.GAME_NETWORK === "restricted" &&
      (row.region_id
        ? regionHealth(row.region_id)?.restricted
        : await networkReady());
    if (needs_network && row.region_id && !item.onlineAllowed)
      console.warn(
        "Region tidak mengaktifkan jaringan game; fallback --network none.",
      );
    const proc = spawnDocker(row.region_id, [
      "run",
      "-i",
      "--name",
      name(id),
      ...(item.onlineAllowed ? gameLimits : offlineLimits),
      "-v",
      name(id) + ":/save",
      "zetavnc",
      String(row.width),
      String(row.height),
    ]);
    proc.stdin.on("error", () => {});
    proc.stdin.end(Buffer.concat([Buffer.from(item.key + "\n"), jar]));
    // FreeJ2ME can leave its AWT window open after reporting a load error.
    proc.stdout.on("data", observeOutput(item));
    proc.stderr.on("data", observeOutput(item));
    proc.stderr.on("data", (b) => {
      if (b.toString().includes("ZETA_EGRESS_OFFLINE"))
        item.onlineAllowed = false;
    });
    proc.on("error", () => (item.failed = true));
    proc.on("close", () => {
      item.failed = true;
      item.closed = true;
      item.agent.close();
      clearTimeout(item.timer);
      item.externalServer?.close();
      for (const socket of item.clients) socket.destroy();
    });
    for (let n = 0; n < 20; n++) {
      if (item.failed || item.gameFailed) throw Error("Runtime");
      await new Promise((r) => setTimeout(r, 500));
      try {
        await dockerAt(
          row.region_id,
          "exec",
          name(id),
          "bash",
          "-c",
          "echo >/dev/tcp/127.0.0.1/5900",
        );
        break;
      } catch {
        if (n === 19) throw Error("VNC");
      }
    }
    // x11vnc becomes ready before Java loads the MIDlet.
    await new Promise((resolve) => setTimeout(resolve, 1250));
    if (item.failed || item.gameFailed) throw Error("Runtime");
    check(live.get(id) === item);
    item.server = createServer((socket) => {
      try {
        socket.pipe(pipe(id, socket, 5900));
      } catch {
        socket.destroy();
      }
    });
    await new Promise((resolve, reject) =>
      item.server.once("error", reject).listen(0, "127.0.0.1", resolve),
    );
    await query(
      "update emulator_instances set state='Online' where id=$1 and ended is null",
      [id],
    );
    try {
      const config = uid ? externalConfig() : null;
      if (config) {
        const isPublic = config.mode === "public";
        const externalServer = await (
          isPublic ? listenPublicVnc : listenExternalVnc
        )(
          config,
          async (peer) => {
            const generation = item.vpnGeneration;
            if (live.get(id) !== item || item.clients.size >= 4) return false;
            const [owner] = await query(
              "select u.id from users u join emulator_instances i on i.uid=u.id where i.id=$1 and i.uid=$2 and i.state='Online' and not u.suspended and i.ended is null and " +
                (isPublic ? peerPredicate : "u.vpn_ip=$3::inet") +
                " and (i.created_by_admin is not null or exists (select 1 from subscriptions s where s.uid=u.id and s.expires>now()))",
              [id, uid, peer],
            );
            const active = !!owner;
            return active &&
              live.get(id) === item &&
              item.vpnGeneration === generation
              ? { generation }
              : false;
          },
          (socket, authorization) => {
            if (
              live.get(id) !== item ||
              item.closed ||
              item.clients.size >= 4 ||
              item.vpnGeneration !== authorization.generation
            )
              return socket.destroy();
            socket.pipe(pipe(id, socket, 5900));
          },
        );
        if (live.get(id) !== item || item.closed) externalServer.close();
        else {
          item.externalServer = externalServer;
          item.externalConfig = config;
        }
      }
    } catch (error) {
      console.error("VNC eksternal tidak tersedia:", error.message);
    }
    supervise(item, id, item.agent.send);
    return { id };
  } catch {
    // Keep the reservation if the worker vanished; the watchdog will clean up when it reconnects.
    await stop(id, "Error").catch(() => {
      item.failed = true;
    });
    check(
      false,
      ((item.networkFailed || item.connectorFailed) && diagnosis(item)) ||
        (item.gameFailed
          ? "FreeJ2ME tidak dapat menjalankan game ini. Coba JAR MIDlet asli atau profil perangkat lain."
          : "Emulator tidak dapat dimulai. Periksa file game dan layanan Docker."),
      item.gameFailed || item.networkFailed || item.connectorFailed ? 422 : 503,
    );
  }
}
export async function access(owner, id, admin = false, address) {
  const [r] = await query(
    `select i.*,u.email,host(u.vpn_ip) as vpn_ip
     from emulator_instances i left join users u on u.id=i.uid
     where i.id=$1 and i.state='Online' and i.ended is null and (${
       admin
         ? "i.admin_owner=$2 and exists(select 1 from admins a join roles r on r.name=a.role where a.id=$2 and '*'=any(r.permissions))"
         : "i.uid=$2 and not u.suspended and (i.created_by_admin is not null or exists(select 1 from subscriptions s where s.uid=u.id and s.expires>now()))"
     })`,
    [id, owner],
  );
  const item = live.get(id);
  check(r && item?.server?.listening && !item.closed);
  const pub =
    item.externalConfig?.mode === "public" && item.externalServer?.listening;
  return {
    password: item.key,
    port: item.server.address().port,
    vpnReady: !pub && !!item.externalServer?.listening,
    external: pub
      ? {
          mode: "public",
          host: item.externalConfig.host,
          port: item.externalServer.address().port,
          ...(address ? await ipStatus(owner, id, address) : {}),
        }
      : validVpnPeer(item.externalConfig, r.vpn_ip) &&
          item.externalServer?.listening
        ? {
            host: item.externalConfig.host,
            port: item.externalServer.address().port,
            account: r.email,
            vpnIp: r.vpn_ip,
          }
        : null,
  };
}
export function upgrade(server, authorize) {
  server.on("upgrade", async (req, socket, head) => {
    if (req.url === workerPath) return;
    if (
      req.url === "/vnc/health" &&
      req.headers.upgrade?.toLowerCase() === "websocket"
    ) {
      const key = req.headers["sec-websocket-key"];
      if (!key || req.headers["sec-websocket-version"] !== "13")
        return socket.destroy();
      const accept = createHash("sha1")
        .update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")
        .digest("base64");
      return socket.end(
        "HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: " +
          accept +
          "\r\n\r\n",
      );
    }
    try {
      const {
        account: { id: uid },
        token,
        admin,
      } = await authorize(req);
      const id = req.url.match(/^\/vnc\/([\da-f-]{36})$/)?.[1];
      await access(uid, id, admin);
      socket.authToken = token;
      check(
        live.get(id)?.clients.size < 4 &&
          req.headers.upgrade?.toLowerCase() === "websocket",
      );
      const input = pipe(id, socket, 6080);
      query(
        "insert into vnc_connections(instance) select id from emulator_instances where id=$1 for key share returning id",
        [id],
      )
        .then(([row]) => {
          if (!row) return;
          const mark = () =>
            query("update vnc_connections set disconnected=now() where id=$1", [
              row.id,
            ]).catch(console.error);
          if (socket.destroyed) mark();
          else socket.once("close", mark);
        })
        .catch(console.error);
      input.write(
        `GET / HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${req.headers["sec-websocket-key"]}\r\nSec-WebSocket-Protocol: binary\r\n\r\n`,
      );
      input.write(head);
      socket.pipe(input);
    } catch {
      socket.destroy();
    }
  });
}
export async function monitor() {
  const active = await query(
    "select id,region_id from emulator_instances where state='Online'",
  );
  for (const [region, instances] of Map.groupBy(active, (r) => r.region_id)) {
    if (region && !regionHealth(region)) continue;
    const rows = await dockerAt(
      region,
      "stats",
      "--no-stream",
      "--format",
      "{{.Name}} {{.CPUPerc}} {{.MemUsage}}",
      ...instances.map((r) => name(r.id)),
    ).catch((error) => error.stdout || "");
    for (const row of rows.split("\n")) {
      const [n, cpu, ram, unit] = row.split(" ");
      if (!instances.some((r) => name(r.id) === n)) continue;
      await query(
        "insert into resource_usage(instance,cpu,ram) select id,$2,$3 from emulator_instances where id=$1 for key share",
        [
          n.slice(5),
          cpu,
          ram === "0B" ? "—" : ram + (unit === "/" ? "" : " " + unit),
        ],
      );
    }
  }
  await query(
    "delete from resource_usage where sampled<now()-interval '24 hours'",
  );
}
let sweeping = false;
export async function sweep() {
  if (sweeping) return;
  sweeping = true;
  try {
    await enforce();
  } finally {
    sweeping = false;
  }
}
async function enforce() {
  const counts = new Map(),
    autoCounts = new Map();
  for (const {
    uid,
    id,
    state,
    started,
    recover,
    restart_minutes,
    retries,
    created_by_admin,
    admin_owner,
    region_id,
  } of await query(
    "select * from emulator_instances where ended is null order by created",
  )) {
    const item = live.get(id);
    let entitled;
    if (admin_owner) {
      entitled = (
        await query(
          "select a.id from admins a join roles r on r.name=a.role where a.id=$1 and '*'=any(r.permissions)",
          [admin_owner],
        )
      ).length;
    } else if (created_by_admin) {
      entitled = (
        await query("select id from users where id=$1 and not suspended", [uid])
      ).length;
    } else {
      const count = (counts.get(uid) || 0) + 1;
      counts.set(uid, count);
      entitled = count <= ((await query(quota, [uid]))[0]?.quota || 0);
    }
    if (region_id && !regionHealth(region_id)) {
      item?.externalServer?.close();
      for (const socket of item?.clients ?? []) socket.destroy();
      if (item) item.failed = true;
      continue; // Retry cleanup on reconnect without blocking other regions.
    }
    if (!entitled) {
      await stop(id).catch(() => {
        if (item) item.failed = true;
      });
      continue;
    }
    if (state === "Starting" && item && !item.failed) continue;
    if (item && item.afk.mode !== "normal" && uid && !created_by_admin) {
      const count = (autoCounts.get(uid) || 0) + 1;
      autoCounts.set(uid, count);
      if (count > ((await query(quota, [uid]))[0]?.afk_slots ?? 0)) {
        item.afk = afkSchema.parse({ mode: "normal" });
        item.stuck = false;
        item.activity.reason = "Kuota AFK paket berkurang";
        await query(
          "update emulator_instances set afk=$2,activity=$3 where id=$1",
          [id, item.afk, item.activity],
        );
      }
    }
    const pause =
      item &&
      (item.activity.ghostSince ||
        (item.afk.mode !== "normal" && paused(item.afk.pause)));
    if (
      pause &&
      !item.activity.ghostSince &&
      item.failed &&
      recover &&
      retries < 3
    )
      continue;
    if (item?.stuck && !pause) {
      const a = item.activity;
      a.restarts = (a.restarts || []).filter((t) => Date.now() - t < 3600000);
      if (a.restarts.length >= 3) {
        a.reason = "Batas restart per jam";
        item.stuck = false;
      } else {
        a.restarts.push(Date.now());
        a.restartCount = (a.restartCount || 0) + 1;
      }
      await query("update emulator_instances set activity=$2 where id=$1", [
        id,
        a,
      ]);
    }
    // Keep the Viewer connection alive if the JVM can still acknowledge a restart.
    // A dead agent falls through to the existing container recovery path.
    if (item?.stuck && !pause && !item.failed && !item.closed) {
      const reply = await item.agent.send({ restart: true }).catch(() => null);
      if (reply?.ghost) {
        item.stuck = false;
        continue;
      }
      if (reply?.restarting) {
        item.stuck = false;
        item.status = null;
        item.missing = 0;
        item.bootUntil = Date.now() + 8000;
        continue;
      }
    }
    const failed = !item || item.failed;
    const scheduled =
      !pause &&
      (item?.stuck ||
        (restart_minutes && Date.now() - started >= restart_minutes * 60000));
    if (failed || scheduled) {
      const stopped = await stop(id, failed ? "Error" : "Stopped").then(
        () => true,
        () => false,
      );
      if (!stopped) continue;
      if ((!failed && scheduled) || (recover && retries < 3)) {
        await query("update emulator_instances set retries=$2 where id=$1", [
          id,
          failed ? retries + 1 : 0,
        ]);
        await launch(uid, null, null, id, { adminOwner: admin_owner }).catch(
          () =>
            uid
              ? query("insert into notifications(uid,message) values($1,$2)", [
                  uid,
                  "Pemulihan sesi gagal: " + id,
                ])
              : console.error("Pemulihan sesi admin gagal", id),
        );
      }
      continue;
    }
    for (const socket of item.clients) {
      if (
        socket.publicPeer &&
        !(
          await query(
            `select u.id from users u join emulator_instances i on i.uid=u.id where u.id=$1 and i.id=$2 and not u.suspended and i.ended is null and i.state='Online' and ${peerPredicate}`,
            [uid, id, socket.publicPeer],
          )
        ).length
      )
        socket.destroy();
      if (
        socket.vpnPeer &&
        !(
          await query(
            "select id from users where id=$1 and not suspended and vpn_ip=$2::inet",
            [uid, socket.vpnPeer],
          )
        ).length
      ) {
        socket.destroy();
        continue;
      }
      if (
        socket.authToken &&
        !(
          await query(
            "select token from tokens where token=$1 and expires>now()",
            [socket.authToken],
          )
        ).length
      )
        socket.destroy();
    }
  }
}
export function disconnectExternal(uid) {
  for (const item of live.values()) {
    if (item.uid !== uid) continue;
    item.vpnGeneration++;
    for (const socket of item.clients)
      if (socket.vpnPeer || socket.publicPeer) socket.destroy();
  }
}
export function revokePeer(uid, peer) {
  for (const item of live.values())
    if (item.uid === uid) {
      item.vpnGeneration++;
      for (const s of item.clients)
        if (s.publicPeer === peer || s.publicPeer + "/32" === peer) s.destroy();
    }
}
export async function control(owner, id, admin, action, body) {
  await access(owner, id, admin);
  const item = live.get(id);
  check(item && !item.closed);
  if (action === "type") {
    check(!item.typing, "Tunggu pengiriman selesai", 429);
    item.typing = true;
    try {
      const result = await item.agent.send({
        type: Buffer.from(body.text).toString("base64"),
        enter: body.enter,
      });
      check(result.ok === true, "Teks gagal dikirim", 503);
      return { ok: true };
    } finally {
      item.typing = false;
    }
  }
  if (action === "resume") {
    check(
      item.activity.ghostSince && item.activity.canResume,
      "Tunggu hingga dialog hantu hilang",
      409,
    );
    check(
      (await item.agent.send({ resume: true })).ok,
      "Dialog hantu masih terlihat",
      409,
    );
    delete item.activity.ghostSince;
    delete item.activity.urgent;
    delete item.activity.canResume;
    if (item.status) item.status.ghost = false;
    await query("update emulator_instances set activity=$2 where id=$1", [
      id,
      item.activity,
    ]);
  }
  if (action === "afk") {
    const cfg = afkSchema.parse(body);
    await tx(async (q) => {
      await q("select pg_advisory_xact_lock(8123)");
      await checkSlots(q, item.uid, id, cfg);
      check(!item.closed);
      await q(
        "update emulator_instances set afk=$2 where id=$1 and ended is null",
        [id, cfg],
      );
    });
    if (item.afk.route !== cfg.route || item.afk.mode !== cfg.mode)
      delete item.activity.travel;
    item.afk = cfg;
    item.activity.reason = null;
    item.activity.tries = 0;
    item.activity.next = 0;
    item.stuck = false;
    await query("update emulator_instances set activity=$2 where id=$1", [
      id,
      item.activity,
    ]);
  }
  item.watching = Date.now() + 4000;
  const { revives, relogs, restartCount, reason } = item.activity;
  return {
    ghostSince: item.activity.ghostSince,
    urgent: item.activity.urgent,
    canResume: item.activity.canResume,
    hp: item.status?.hp,
    mp: item.status?.mp,
    ready: !!item.status,
    focus: item.status?.focus,
    config: item.afk,
    action: item.action,
    revives,
    relogs,
    restartCount,
    reason,
  };
}
