import ssh2 from "ssh2";
const { Client, utils } = ssh2;
import ipaddr from "ipaddr.js";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { rateLimit } from "express-rate-limit";
import argon2 from "argon2";
import { z } from "zod";
import { query, tx, check } from "./db.js";
import { requireFactor } from "./factors.js";
import { seal, unseal } from "./vps/crypto.js";
import { regionHealth, renewInvite } from "./regions.js";

const domain = z
  .string()
  .max(253)
  .regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/);
const capacity = z.coerce.number().int().min(1).max(100);
const target = z.object({
  host: z.ipv4(),
  port: z.coerce.number().int().min(1).max(65535),
  username: z.string().regex(/^[a-z_][a-z0-9_-]{0,31}$/),
});
export function allowed(host) {
  return (
    ipaddr.IPv4.isValidFourPartDecimal(host) &&
    ipaddr.parse(host).range() === "unicast"
  );
}
const fingerprint = (raw) =>
  "SHA256:" +
  createHash("sha256").update(raw).digest("base64").replace(/=+$/, "");
export function ssh(endpoint, pin, auth = {}) {
  return new Promise((resolve, reject) => {
    const c = new Client();
    let seen;
    const fail = () => {
      c.destroy();
      reject(Error("SSH"));
    };
    c.on("error", fail)
      .once("close", () => reject(Error("SSH")))
      .once("ready", () => {
        if (!pin || pin !== seen) return fail();
        resolve(c);
      });
    c.connect({
      ...endpoint,
      ...auth,
      readyTimeout: 12000,
      keepaliveInterval: 15000,
      hostVerifier(raw) {
        seen = fingerprint(raw);
        if (!pin) {
          resolve(seen);
          return false;
        }
        return seen === pin;
      },
    });
  });
}
const messages = {
  ZRAM: "Swap zram",
  KEYONLY: "Login SSH dengan kunci",
  CHECK: "Prasyarat, jam dan DNS",
  PACKAGES: "Paket dasar",
  DOCKER: "Docker Engine",
  FIREWALL: "Firewall",
  AGENT: "Agen dan image",
  TLS: "Sertifikat TLS",
  ORBIT: "Tes Orbit",
  SERVICE: "Layanan worker",
  START: "Log: mulai",
  STOP: "Log: berhenti",
  NETWORK: "Log: jaringan",
  FAIL: "Log: kegagalan",
};
function run(c, command, input, progress) {
  return new Promise((resolve, reject) => {
    const fail = () => {
      clearTimeout(timer);
      reject(Error("Worker"));
    };
    const timer = setTimeout(() => {
      c.destroy();
      fail();
    }, 1800000);
    c.once("close", fail);
    c.exec(command, (err, stream) => {
      if (err) return fail();
      let tail = "";
      stream.stderr.resume();
      stream.on("data", (chunk) => {
        const lines = (tail + chunk).split("\n");
        tail = lines.pop().slice(-100);
        for (const l of lines) {
          if (Object.hasOwn(messages, l)) progress(messages[l]);
          const spec = l.match(/^SPECS (\d{1,10}) (\d{1,5})$/);
          if (spec)
            progress(
              spec[1] +
                " MiB · " +
                spec[2] +
                " CPU · saran awal " +
                Math.max(
                  0,
                  Math.min(100, spec[2] * 4, Math.floor((spec[1] - 700) / 512)),
                ) +
                " sesi",
            );
        }
      });
      stream.on("error", fail).once("close", (code) => {
        clearTimeout(timer);
        code === 0 ? resolve() : fail();
      });
      stream.end(input);
    });
  });
}
export async function verify(req) {
  check(req.account.role === "superadmin");
  check(process.env.NODE_ENV !== "production" || req.secure, "Gunakan HTTPS");
  const [a] = await query("select hash from admins where id=$1", [req.uid]);
  check(
    await argon2.verify(a.hash, z.string().max(128).parse(req.body.password)),
    "Verifikasi gagal",
  );
  await tx(async (q) => {
    check(
      (
        await q(
          "select owner from factors where owner=$1 and enabled for update",
          ["admin:" + req.uid],
        )
      ).length,
      "Aktifkan 2FA admin",
    );
    await requireFactor(
      true,
      req.uid,
      z
        .string()
        .regex(/^\d{6}$/)
        .parse(req.body.otp),
      q,
    );
  });
}
const approvals = new Map(),
  busy = new Set();
async function bootstrap(c, pub, username, progress) {
  const script = (name) =>
    readFile("deployment/scripts/worker-" + name + ".sh", "utf8");
  let input =
    "set -euo pipefail\nstage=$(mktemp -d)\ntrap 'rm -rf \"$stage\"' EXIT\n";
  for (const file of ["managed", "install"])
    input +=
      "echo " +
      Buffer.from(await script(file)).toString("base64") +
      ' | base64 -d >"$stage/' +
      file +
      '"\n';
  if (process.env.ZETA_WORKER_IMAGE) {
    const image = z
      .string()
      .regex(/^[a-z0-9][a-z0-9./:_-]+@sha256:[a-f0-9]{64}$/)
      .parse(process.env.ZETA_WORKER_IMAGE);
    input += "echo '" + image + '\' >"$stage/image"\n';
  }
  input += "pub='" + pub.trim() + "'\n" + (await script("bootstrap"));
  await run(
    c,
    username === "root" ? "bash -s" : "sudo -n bash -s",
    input,
    progress,
  );
}
export function regionAdmin(admin) {
  admin.use("/regions/ssh", rateLimit({ limit: 8, windowMs: 60000 }));
  admin.post("/regions/ssh/fingerprint", async (req, res) => {
    await verify(req);
    const endpoint = target.parse(req.body);
    check(allowed(endpoint.host), "Gunakan IPv4 publik VPS khusus");
    const pin = await ssh(endpoint).catch(() => null);
    check(pin, "Tidak dapat membaca sidik jari SSH", 502);
    for (const [k, a] of approvals)
      if (a.expires < Date.now()) approvals.delete(k);
    const proof = randomBytes(32).toString("hex");
    approvals.set(proof, {
      endpoint,
      pin,
      session: req.token,
      expires: Date.now() + 120000,
    });
    res.json({ pin, proof });
  });
  admin.post("/regions/settings", async (req, res) => {
    check(req.account.role === "superadmin");
    const { id, limit, drain, host } = z
      .object({
        id: z.uuid(),
        limit: capacity,
        drain: z.boolean(),
        host: domain.or(z.literal("")),
      })
      .parse(req.body);
    check(!busy.has(id), "Region sedang sibuk");
    const [r] = await query(
      "update emulator_regions set max_instances=$2,draining=$3,gateway_host=$4 where id=$1 and (provision is null or gateway_host is not distinct from $4) returning id",
      [id, limit, drain, host || null],
    );
    check(r, "Region tidak tersedia");
    res.json({ ok: true });
  });
  admin.post("/regions/ssh/action", async (req, res) => {
    check(req.account.role === "superadmin");
    const b = req.body,
      action = z
        .enum([
          "create",
          "install",
          "restart",
          "test",
          "update",
          "log",
          "rotate",
          "uninstall",
        ])
        .parse(b.action);
    let cfg,
      first,
      installed = false;
    const id = action === "create" ? randomUUID() : z.uuid().parse(b.id);
    if (action === "create") {
      const a = approvals.get(b.proof);
      approvals.delete(b.proof);
      check(
        a &&
          a.session === req.token &&
          a.pin === b.pin &&
          a.expires > Date.now(),
        "Periksa sidik jari lagi",
      );
      domain.parse(process.env.ADMIN_HOST);
      domain.parse(new URL(process.env.PUBLIC_URL).hostname);
      const secret = z.string().min(1).max(16384).parse(b.secret);
      delete b.secret;
      first = {
        endpoint: a.endpoint,
        auth: b.privateKey ? { privateKey: secret } : { password: secret },
      };
      cfg = {
        host: a.endpoint.host,
        port: a.endpoint.port,
        pin: a.pin,
        network: b.network === true,
        public: b.public === true,
        zram: b.zram === true,
        keyonly: b.keyonly === true && b.privateKey === true,
      };
      const keys = utils.generateKeyPairSync("ed25519");
      cfg.key = seal(keys.private, "region:" + id);
      first.pub = keys.public;
      await query(
        "insert into emulator_regions(id,name,max_instances,draining,gateway_host,provider_note,provision) values($1,$2,$3,true,$4,$5,$6)",
        [
          id,
          z.string().trim().min(1).max(60).parse(b.name),
          capacity.parse(b.limit),
          domain.parse(b.domain),
          z
            .string()
            .max(200)
            .parse(b.note || ""),
          cfg,
        ],
      );
    } else await verify(req);
    const [row] = await query(
      "select provision,gateway_host,worker_hash,draining from emulator_regions where id=$1",
      [id],
    );
    check(row?.provision, "Region SSH tidak ditemukan");
    cfg = row.provision;
    check(allowed(cfg.host) && !busy.has(id), "Region sedang sibuk");
    const changing = !["log", "test"].includes(action);
    if (changing)
      await tx(async (q) => {
        await q("select pg_advisory_xact_lock(8123)");
        check(
          (
            await q(
              "select id from emulator_regions where id=$1 and draining for update",
              [id],
            )
          ).length,
          "Aktifkan drain dahulu",
        );
        check(
          !(
            await q(
              "select id from emulator_instances where region_id=$1 and ($2 or ended is null) limit 1",
              [id, action === "uninstall"],
            )
          ).length,
          "Masih ada sesi atau volume tersimpan",
        );
      });
    check(!busy.has(id));
    busy.add(id);
    res.set({ "Content-Type": "text/event-stream", "X-Accel-Buffering": "no" });
    const progress = (step, state = "running") =>
      res.write("data: " + JSON.stringify({ step, state, id }) + "\n\n");
    let c,
      step = "SSH";
    const log = (s) => {
      step = s;
      progress(s);
    };
    const heartbeat = setInterval(() => res.write(": keepalive\n\n"), 15000);
    try {
      await query("insert into audit_logs(aid,action) values($1,$2)", [
        req.uid,
        "Region " + action + " " + id,
      ]);
      if (first) {
        log("SSH · konfirmasi kunci");
        c = await ssh(first.endpoint, cfg.pin, first.auth);
        first.auth = null;
        await bootstrap(c, first.pub, first.endpoint.username, log);
        installed = true;
        c.end();
      }
      log("SSH · kunci layanan");
      c = await ssh(
        { host: cfg.host, port: cfg.port, username: "zeta-deploy" },
        cfg.pin,
        { privateKey: unseal(cfg.key, "region:" + id) },
      );
      const install = ["create", "install"].includes(action);

      let input = action + "\n";
      if (install) {
        const invite = row.worker_hash ? "" : (await renewInvite(id)).token;
        input = [
          "install",
          "https://" + domain.parse(process.env.ADMIN_HOST),
          id,
          row.gateway_host,
          "https://" + domain.parse(new URL(process.env.PUBLIC_URL).hostname),
          cfg.port,
          invite,
          +cfg.public,
          Number(!!cfg.zram),
          Number(!!cfg.keyonly),
          Number(!!cfg.network),
          "",
        ].join("\n");
      }
      if (action === "rotate") {
        const pair = utils.generateKeyPairSync("ed25519");
        const next = seal(pair.private, "region:" + id);
        const pub = pair.public.trim().split(" ").slice(0, 2).join(" ");
        await run(c, "worker", "rotate\n" + pub + "\n", log);
        c.end();
        c = await ssh(
          { host: cfg.host, port: cfg.port, username: "zeta-deploy" },
          cfg.pin,
          { privateKey: pair.private },
        );
        await query("update emulator_regions set provision=$2 where id=$1", [
          id,
          { ...cfg, key: next },
        ]);
        input = "commit-key\n" + pub + "\n";
      }
      await run(c, "worker", input, log);
      if (install) {
        log("Memeriksa koneksi");
        for (let i = 0; i < 30 && !regionHealth(id)?.direct; i++)
          await delay(1000);
        check(regionHealth(id)?.direct);
        await query("update emulator_regions set draining=false where id=$1", [
          id,
        ]);
      }
      if (action === "uninstall")
        await query("delete from emulator_regions where id=$1 and draining", [
          id,
        ]);
      progress("Selesai", "done");
    } catch {
      if (first && !installed)
        await query(
          "delete from emulator_regions where id=$1 and worker_hash is null",
          [id],
        ).catch(() => {});
      progress("Gagal: " + step, "failed");
      await query("insert into audit_logs(aid,action) values($1,$2)", [
        req.uid,
        "Region gagal " + action + " " + id,
      ]).catch(() => {});
    } finally {
      c?.end();
      clearInterval(heartbeat);
      busy.delete(id);
      res.end();
    }
  });
}
