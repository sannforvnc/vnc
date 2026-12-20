import { methods } from "./gateways/index.js";
import {
  webhook as fintarWebhook,
  deliveries,
  requeue,
} from "./gateways/webhook.js";
import { regionAdmin, verify } from "./region-admin.js";
import { authentication, googleEnabled, sessionCookie } from "./auth.js";
import { emailRoutes, webhook } from "./mail/routes.js";
import { enqueue } from "./mail/queue.js";
import { accountSales, accountCatalog } from "./account-sales.js";
import { issueInvoice } from "./pay.js";
import { factors } from "./factors.js";
import { protect, edge } from "./edge.js";
import { catalog, waitlist, regions, publicRegion } from "./catalog.js";
import { safety } from "./vps/safety.js";
import { pricing } from "./vps/pricing.js";
import { inventory } from "./vps/inventory.js";
import { vps } from "./vps/routes.js";
import { accounts } from "./vps/accounts.js";
import { control, revokePeer, sweep } from "./runtime.js";
import { pauseSchema } from "./afk.js";
import { allowIp, ipStatus } from "./public-ips.js";
import { createRegion, listRegions, renewInvite } from "./regions.js";
import { readFile } from "node:fs/promises";
import { provisionVpn } from "./vpn-profile.js";
import { backup } from "./backup.js";
import { save } from "./saves.js";
import express from "express";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import cookies from "cookie-parser";
import argon2 from "argon2";
import { createHash, randomBytes } from "node:crypto";
import multer from "multer";
import { z } from "zod";
import os from "node:os";
import { statfs } from "node:fs/promises";
import { query, check, grant, tx } from "./db.js";
import { purchase, reconcile, callback, topUp } from "./pay.js";
import { buyWithBalance, creditBalance } from "./wallet.js";
import { upload } from "./archive.js";
import {
  quota,
  launch,
  access,
  sessionDiagnosis,
  stop,
  deleteSession,
  disconnectExternal,
} from "./runtime.js";
import { vpnConfig, validVpnPeer } from "./external-vnc.js";
const hash = (s) =>
  createHash("sha256")
    .update(s || "")
    .digest("hex");
const text = z.string().trim().min(1).max(150),
  id = z.coerce.number().int().positive(),
  uuid = z.uuid(),
  password = z.string().min(12).max(128),
  email = z.email().max(254).toLowerCase();
const auth = z.object({ email, password });
const plan = z.object({
  name: text,
  price: id.max(10000000),
  days: id.max(3650),
  slots: id.max(100),
  afk_slots: z.coerce.number().int().min(0).max(100).default(1),
  active: z.boolean(),
});
const controls = z.object({
  buttons: z
    .array(
      z.object({
        label: text.max(24),
        code: z
          .string()
          .regex(
            /^(Arrow(Up|Down|Left|Right)|Digit[0-9]|Key[A-Z]|F[12]|Escape|Enter|Space)$/,
          ),
        x: z.number().min(0).max(100),
        y: z.number().min(0).max(100),
        size: id.max(140),
        opacity: z.number().min(0.1).max(1),
        color: z.string().regex(/^#[a-f0-9]{6}$/i),
        round: z.boolean(),
      }),
    )
    .min(1)
    .max(40),
  sensitivity: id.max(80),
});
const files = multer({
  limits: { files: 2, fileSize: 8388608, fields: 5, fieldSize: 512 },
}).fields([
  { name: "jar", maxCount: 1 },
  { name: "jad", maxCount: 1 },
]);
const production = process.env.NODE_ENV === "production";
export const isAdmin = (req) => req.headers.host === process.env.ADMIN_HOST;
export function origin(req) {
  const o = req.headers.origin;
  check(
    o === `${production ? "https" : "http"}://${req.headers.host}` ||
      (!production && o === `https://${req.headers.host}`),
  );
}
export async function identity(req) {
  const admin = isAdmin(req);
  const token = hash(req.cookies?.[admin ? "admin" : "customer"]);
  const [account] = await query(
    admin
      ? "select a.id,a.email,a.role,r.permissions from admins a join roles r on r.name=a.role join tokens t on t.aid=a.id where token=$1 and expires>now()"
      : "select u.id,u.email,u.name,u.theme,u.home_layout,u.email_verified_at,u.google_sub is not null google_linked,u.hash is not null has_password,(select deadline from email_settings) verification_deadline from users u join tokens t on t.uid=u.id where token=$1 and expires>now() and (absolute_end is null or absolute_end>now()) and not suspended",
    [token],
  );
  check(account, "Silakan masuk kembali", 401);
  if (production && admin && req.headers.upgrade)
    check(
      (
        await query("select 1 from factors where owner=$1 and enabled", [
          "admin:" + account.id,
        ])
      ).length,
    );
  return { account, token, admin };
}
export const app = express();
if (production) app.set("trust proxy", "loopback");
app.use(
  async (req, res, next) => {
    const gateways =
      req.method === "GET" &&
      !isAdmin(req) &&
      req.accepts("html") &&
      !req.path.startsWith("/api/") &&
      !req.path.startsWith("/assets/")
        ? (
            await query(
              "select gateway_host from emulator_regions where gateway_host is not null",
            )
          ).map((r) => "wss://" + r.gateway_host)
        : [];
    const popup =
      googleEnabled() &&
      !isAdmin(req) &&
      ["/login", "/register"].includes(req.path);
    const frames = popup
      ? ["https://accounts.google.com", "https://*.firebaseapp.com"]
      : [];
    return helmet({
      crossOriginOpenerPolicy: {
        policy: popup ? "same-origin-allow-popups" : "same-origin",
      },
      contentSecurityPolicy: {
        directives: {
          "script-src": [
            "'self'",
            "https://challenges.cloudflare.com",
            ...(popup ? ["https://apis.google.com"] : []),
          ],
          "frame-src": ["https://challenges.cloudflare.com", ...frames],
          "connect-src": [
            ...gateways,
            "'self'",
            ...(popup
              ? [
                  ...frames,
                  "https://identitytoolkit.googleapis.com",
                  "https://securetoken.googleapis.com",
                  "https://www.googleapis.com",
                ]
              : []),
          ],
          "img-src": ["'self'", "data:"],
          "upgrade-insecure-requests": production ? [] : null,
        },
      },
    })(req, res, next);
  },
  (req, res, next) => {
    res.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    next();
  },
  cookies(),
);
const api = express.Router();
app.use("/api", api);
api.post(
  "/fintar/webhook",
  express.raw({ type: "application/json", inflate: false }),
  fintarWebhook,
);
api.use(rateLimit({ limit: 180, windowMs: 60000 }));
api.get("/health", async (req, res) => res.json(await query("select 1 as ok")));
// Read only the release published after the main deployment passes its checks.
api.get("/worker-release", async (_req, res) => {
  const version = await readFile(".git/zetavnc-worker-release", "utf8").catch(
    () => "",
  );
  res.set("Cache-Control", "no-store");
  check(
    /^[0-9a-f]{40}$/.test(version.trim()),
    "Rilis worker belum tersedia",
    503,
  );
  res.type("text/plain").send(version.trim());
});
api.post("/smtp2go/webhook", express.json({ limit: "64kb" }), webhook);
if (!production)
  api.post("/callback", express.raw({ type: "application/json" }), callback);
api.use(express.json({ limit: "48kb" }), (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (req.method !== "GET") origin(req);

  next();
});
api.get("/announcement", async (req, res) =>
  res.json((await query("select announcement from email_settings"))[0]),
);
catalog(api);
api.get("/payment-methods", async (req, res) => res.json(await methods()));
accountCatalog(api);
protect(api);
authentication(api, isAdmin);
api.get("/packages", async (req, res) =>
  res.json(await query("select * from packages where active order by price")),
);
api.use(async (req, res, next) => {
  Object.assign(req, await identity(req));
  req.uid = req.account.id;
  if (
    production &&
    req.admin &&
    !(
      await query("select 1 from factors where owner=$1 and enabled", [
        "admin:" + req.uid,
      ])
    ).length
  ) {
    if (req.path === "/me")
      return res.json({ account: req.account, enroll: true });
    check(
      ["/factor", "/logout", "/logout-all"].includes(req.path),
      "Aktifkan 2FA admin",
    );
  }
  next();
});
factors(api);
api.post("/activity", async (req, res) => {
  check(!req.admin);
  const [row] = await query(
    `update tokens set expires=least(now()+interval '720 hours',absolute_end)
 where token=$1 and expires>now() and expires<now()+interval '360 hours' and absolute_end>expires
 returning extract(epoch from expires-now())*1000 as ttl`,
    [req.token],
  );
  if (row) sessionCookie(res, req.cookies.customer, false, Math.floor(row.ttl));
  res.json({ ok: true });
});
api.post("/home-layout", async (req, res) => {
  check(!req.admin);
  const layout = z
    .object({
      order: z
        .array(z.number().int().min(0).max(7))
        .length(8)
        .refine((a) => new Set(a).size === 8),
      hidden: z.array(z.number().int().min(0).max(7)).max(8),
      accent: z.enum(["iris", "sea", "rose"]),
    })
    .parse(req.body);
  await query("update users set home_layout=$1 where id=$2", [layout, req.uid]);
  res.json({ ok: true });
});
api.post("/logout-all", async (req, res) => {
  await query(
    req.admin
      ? "delete from tokens where aid=$1"
      : "delete from tokens where uid=$1",
    [req.uid],
  );
  res.clearCookie(req.admin ? "admin" : "customer");
  res.json({ ok: true });
});
api.post("/logout", async (req, res) => {
  await query("delete from tokens where token=$1", [req.token]);
  res.clearCookie(req.admin ? "admin" : "customer");
  res.json({ ok: true });
});
api.post(
  "/sessions/:id/type",
  rateLimit({
    limit: 10,
    windowMs: 60000,
    keyGenerator: (req) => `${req.admin}:${req.uid}`,
  }),
  async (req, res) => {
    const body = z
      .object({
        text: z
          .string()
          .min(1)
          .max(200)
          .regex(/^[^\p{Cc}]+$/u),
        enter: z.boolean().default(false),
      })
      .strict()
      .parse(req.body);
    res.json(
      await control(
        req.uid,
        uuid.parse(req.params.id),
        req.admin,
        "type",
        body,
      ),
    );
  },
);
api.get("/sessions/:id/status", async (req, res) =>
  res.json(
    await control(req.uid, uuid.parse(req.params.id), req.admin, "status"),
  ),
);
api.post("/sessions/:id/resume", async (req, res) =>
  res.json(
    await control(req.uid, uuid.parse(req.params.id), req.admin, "resume"),
  ),
);
api.post("/sessions/:id/afk", async (req, res) =>
  res.json(
    await control(
      req.uid,
      uuid.parse(req.params.id),
      req.admin,
      "afk",
      req.body,
    ),
  ),
);
api.get("/afk-presets", async (req, res) =>
  res.json(await query("select * from afk_presets order by name")),
);
const customer = express.Router(),
  admin = express.Router();
api.use((req, res, next) =>
  req.admin ? admin(req, res, next) : customer(req, res, next),
);
const gamesSql = `select g.*,v.meta,v.bytes,v.sha,v.created,(f.jad is not null) as jad from games g join game_versions v on v.id=g.current_id and v.game=g.id join game_files f on f.version=v.id`;
const withDiagnosis = (row) => ({
  ...row,
  diagnosis: sessionDiagnosis(row.id),
});
const runsSql = `select i.*,(select name from emulator_regions where id=i.region_id) region_name,(select json_build_object('cpu',cpu,'ram',ram,'sampled',sampled) from resource_usage where instance=i.id order by sampled desc limit 1) usage,(select created from saves where instance=i.id) as backup,g.name,g.id game from emulator_instances i join game_versions v on v.id=i.version join games g on g.id=v.game`;
customer.post(
  [
    "/purchase",
    "/wallet/topup",
    "/wallet/buy",
    "/start",
    "/start/template",
    "/voucher",
    "/account-order",
    "/vps/renew",
    "/session",
  ],
  (req, res, next) => {
    if (req.path != "/session" || req.body.action === "restart")
      check(
        req.account.email_verified_at ||
          req.account.verification_deadline > Date.now(),
        "Verifikasi email dahulu",
      );
    next();
  },
);
const cloudAction = vps(customer);
accountSales(api, customer, admin, issueInvoice);
customer.post("/waitlist", waitlist);
customer.post(
  "/voucher",
  rateLimit({ limit: 6, windowMs: 60000 }),
  async ({ uid, body }, res) => {
    const code = hash(z.string().trim().min(16).max(64).parse(body.code));
    await tx(async (q) => {
      const [voucher] = await q(
        "update rental_vouchers set redeemed_by=$2, redeemed_at=now() where digest=$1 and redeemed_by is null and expires>now() returning plan",
        [code, uid],
      );
      check(voucher, "Voucher tidak berlaku", 409);
      await grant(q, uid, voucher.plan, new Date());
    });
    res.json({ ok: true });
  },
);
customer.get("/placement", async (_req, res) => {
  res.json({ regions: (await regions(true)).map(publicRegion) });
});
customer.get("/me", async ({ uid, account }, res) => {
  const [
    games,
    profiles,
    runs,
    plans,
    invoices,
    notes,
    tickets,
    favorites,
    configs,
    categories,
    wallet,
  ] = await Promise.all([
    query(
      gamesSql +
        " where active and (owner=$1 or owner is null) order by v.created desc",
      [uid],
    ),
    query("select * from emulator_profiles"),
    query(runsSql + " where uid=$1 order by created desc limit 100", [uid]),
    query(
      `select q.*, (select count(*)::int from emulator_instances i where i.uid=q.uid
      and i.ended is null and i.created_by_admin is null) as used from (${quota}) q`,
      [uid],
    ),
    query(
      "select id,plan,kind,created,total,status,expires,gateway,method,fee_bearer,fee,livemode,case when status='PENDING' and expires>now() then payment end payment from invoices where uid=$1 order by created desc limit 60",
      [uid],
    ),
    query(
      "select * from notifications where uid=$1 order by created desc limit 60",
      [uid],
    ),
    query("select * from support_tickets where uid=$1 order by created desc", [
      uid,
    ]),
    query("select game from favorites where uid=$1", [uid]),
    query("select game,config from emulator_templates where uid=$1", [uid]),
    query("select * from game_categories"),
    query(
      `select u.balance, coalesce((select json_agg(e order by created desc,id desc) from
      (select id,kind,amount::text,balance_after::text,note,created from wallet_entries where uid=u.id order by created desc,id desc limit 50) e),'[]') as entries from users u where u.id=$1`,
      [uid],
    ),
  ]);
  res.json({
    presets: await query("select * from control_presets order by name"),
    account,
    regions: await listRegions(),
    games,
    profiles,
    runs: runs.map(({ usage, ...run }) => withDiagnosis(run)),
    sub: plans[0],
    periods: await query(
      "select name,slots,afk_slots,starts,ends from rental_periods where uid=$1 and starts>now() order by starts limit 20",
      [uid],
    ),
    invoices,
    notes,
    tickets,
    favorites,
    configs,
    categories,
    wallet: wallet[0],
    methods: await methods(),
  });
});
customer.post("/games", files, async (req, res) =>
  res.json(await upload(req.uid, req.files, req.body)),
);
customer.post("/favorite", async ({ uid, body }, res) =>
  res.json(
    await query(
      body.on
        ? "insert into favorites select $1,id from games where id=$2 and (owner is null or owner=$1) on conflict do nothing"
        : "delete from favorites where uid=$1 and game=$2",
      [uid, id.parse(body.game)],
    ),
  ),
);
customer.post("/profile", async ({ uid, body }, res) => {
  const theme = z
    .enum(["Midnight Glass", "Aurora Glass", "Light Glass", "Dark Minimal"])
    .parse(body.theme);
  await tx(async (q) => {
    await q("update users set name=$2,theme=$3 where id=$1", [
      uid,
      text.parse(body.name),
      theme,
    ]);
    if (body.password) {
      const [user] = await q(
        "select id,email,hash from users where id=$1 for update",
        [uid],
      );
      check(
        user.hash && (await argon2.verify(user.hash, password.parse(body.old))),
      );
      await q("update users set hash=$2 where id=$1", [
        uid,
        await argon2.hash(password.parse(body.password)),
      ]);
      await q("delete from tokens where uid=$1", [uid]);
      await q(
        "update email_codes set used_at=now() where uid=$1 and used_at is null",
        [uid],
      );
      await enqueue(q, user, "changed");
    }
  });
  res.json({ ok: true });
});
customer.post("/support", async ({ uid, body }, res) =>
  res.json(
    await query("insert into support_tickets(uid,question) values($1,$2)", [
      uid,
      text.max(2000).parse(body.question),
    ]),
  ),
);
customer.post("/read", async ({ uid }, res) =>
  res.json(
    await query("update notifications set seen=true where uid=$1", [uid]),
  ),
);
customer.post("/purchase", async ({ uid, body }, res) => {
  res.json(
    await purchase(uid, id.parse(body.id), undefined, {
      method: body.method,
      delivery: body.delivery,
    }),
  );
});
const rupiah = z
  .union([z.string(), z.number().int().positive().max(Number.MAX_SAFE_INTEGER)])
  .transform(String)
  .pipe(z.string().regex(/^[1-9][0-9]{0,19}$/));
customer.post("/wallet/topup", async ({ uid, body }, res) =>
  res.json(
    await topUp(uid, Number(rupiah.parse(body.amount)), undefined, {
      method: body.method,
      delivery: body.delivery,
    }),
  ),
);
customer.post("/wallet/buy", async ({ uid, body }, res) =>
  res.json(
    await buyWithBalance(
      uid,
      id.parse(body.id),
      uuid.parse(body.requestId),
      id.max(10000000).parse(body.price),
    ),
  ),
);
customer.post("/check", async ({ uid, body }, res) =>
  res.json(await reconcile(uuid.parse(body.id), uid)),
);
customer.post("/start", async ({ uid, body }, res) =>
  res.json(
    await launch(uid, id.parse(body.game), text.parse(body.profile), null, {
      afk: body.afk,
      region: body.region ? uuid.parse(body.region) : null,
    }),
  ),
);
customer.post("/start/template", async ({ uid, body }, res) =>
  res.json(
    await launch(uid, id.parse(body.game), null, null, {
      template: true,
      templateProfile: body.profile == null ? null : text.parse(body.profile),
      afk: body.afk,
      region: body.region ? uuid.parse(body.region) : null,
    }),
  ),
);
customer.post("/control", async ({ uid, body }, res) => {
  const config = controls.parse(body.config);
  res.json(
    await query(
      `insert into emulator_templates select $1,id,$3 from games where id=$2 and (owner is null or owner=$1) on conflict(uid,game) do update set config=$3`,
      [uid, id.parse(body.game), config],
    ),
  );
});
customer.post("/automation", async ({ uid, body }, res) =>
  res.json(
    await query(
      "update emulator_instances set recover=$3,restart_minutes=$4,retries=0 where id=$1 and uid=$2 returning id",
      [
        uuid.parse(body.id),
        uid,
        z.boolean().parse(body.recover),
        body.minutes ? id.min(10).max(10080).parse(body.minutes) : null,
      ],
    ),
  ),
);
customer.post("/save", async ({ uid, body }, res) =>
  res.json(
    await save(uid, uuid.parse(body.id), z.boolean().parse(body.restore)),
  ),
);
customer.get("/vnc/status", async (req, res) => {
  const id = uuid.parse(req.query.id);
  await access(req.uid, id);
  res.json(await ipStatus(req.uid, id, req.ip));
});
customer.post(
  "/vnc/allow-ip",
  rateLimit({ limit: 12, windowMs: 60000 }),
  async (req, res) => {
    const id = uuid.parse(req.body.id),
      uid = req.uid;
    check((await access(uid, id)).external?.mode === "public");
    for (const row of await allowIp(uid, id, req.ip)) revokePeer(uid, row.ip);
    res.json(await ipStatus(uid, id, req.ip));
  },
);
customer.delete("/vnc/ip/:id", async (req, res) => {
  const [row] = await query(
    "delete from user_vnc_ips where uid=$1 and id=$2 returning ip::text ip",
    [req.uid, id.parse(req.params.id)],
  );
  check(row);
  revokePeer(req.uid, row.ip);
  res.json({ ok: true });
});
customer.post("/access", async ({ uid, body, ip, token }, res) =>
  res.json(await access(uid, uuid.parse(body.id), false, ip, token)),
);
customer.post(
  "/vpn/profile",
  rateLimit({ limit: 8, windowMs: 60000 }),
  async ({ uid, body }, res) => {
    check(
      process.env.VNC_EXTERNAL_MODE !== "public",
      "Mode publik tidak memakai WireGuard.",
      410,
    );
    const key = uuid.parse(body.id);
    const connection = await access(uid, key);
    check(
      connection.vpnReady,
      "VPN belum siap untuk sesi ini. Gunakan Main di Web atau mulai ulang sesi setelah VPN aktif.",
      503,
    );
    const profile = await provisionVpn(uid);
    // Recheck account and session after the privileged operation, before returning the profile.
    check((await access(uid, key)).external, "Profil VPN belum tersedia.", 409);
    res.attachment("ZetaVNC.conf").type("text/plain").send(profile);
  },
);
customer.post("/session", async ({ uid, body }, res) => {
  z.enum(["logs", "restart", "stop"]).parse(body.action);
  const key = uuid.parse(body.id);
  const [r] = await query(
    "select * from emulator_instances where id=$1 and uid=$2",
    [key, uid],
  );
  check(r && r.state !== "Starting");
  if (body.action === "logs")
    return res.json({
      logs:
        sessionDiagnosis(key) || "Belum ada gangguan jaringan yang terdeteksi.",
    });
  const profile =
    body.action === "restart" && body.profile != null
      ? text.parse(body.profile)
      : null;
  if (profile) {
    check(r.ended, "Hentikan sesi sebelum mengganti profil.", 409);
    check(
      (
        await query("select name from emulator_profiles where name=$1", [
          profile,
        ])
      ).length,
      "Profil perangkat tidak tersedia",
      409,
    );
  }
  if (!r.ended) await stop(key);
  res.json(
    body.action === "restart"
      ? await launch(uid, null, profile, key)
      : { ok: true },
  );
});
admin.use((req, res, next) => {
  const p = req.account.permissions;
  check(
    p.includes("*") || p.includes(req.path.split("/")[1]) || req.path === "/me",
  );
  if (req.method === "POST")
    res.on("finish", () => {
      if (res.statusCode < 400)
        query("insert into audit_logs(aid,action) values($1,$2)", [
          req.uid,
          req.path + " " + String(req.body?.id || "").slice(0, 60),
        ]).catch(console.error);
    });
  next();
});
emailRoutes(customer, admin);
regionAdmin(admin);
accounts(admin);
edge(admin);
pricing(admin);
safety(admin, customer);
inventory(admin, customer);
admin.post(
  "/cloud/action",
  rateLimit({ limit: 10, windowMs: 60000 }),
  cloudAction,
);
admin.get("/me", async ({ account }, res) => {
  const full = account.permissions.includes("*"),
    data = { account };
  if (full) {
    const fs = await statfs(".");
    Object.assign(data, {
      regions: await listRegions(true),
      backups: await query(
        "select * from backup_jobs order by id desc limit 50",
      ),
      roles: await query("select * from roles"),
      admins: await query("select id,email,role from admins"),
      presets: await query("select * from control_presets order by name"),
      users: await query(
        "select u.id,u.email,u.name,u.suspended,u.vnc_ip_lock,u.created,u.balance,host(u.vpn_ip) as vpn_ip,s.expires,s.slots from users u left join current_rental s on s.uid=u.id order by u.id desc",
      ),
      packages: await query("select * from packages order by price"),
      runs: (await query(runsSql + " order by created desc limit 200")).map(
        withDiagnosis,
      ),
      invoices: await query(
        "select id,uid,plan,kind,created,total,status,expires,gateway,method,fee_bearer,fee,net,livemode,provider from invoices order by created desc limit 200",
      ),
      audit: await query(
        "select coalesce(email,'Sistem') email,action,created from audit_logs left join admins on admins.id=aid order by created desc limit 300",
      ),
      system: {
        ram: 1 - os.freemem() / os.totalmem(),
        disk: 1 - fs.bavail / fs.blocks,
        load: os.loadavg()[0],
        uptime: os.uptime(),
      },
      revenue: (
        await query("select coalesce(sum(amount),0) total from payments")
      )[0].total,
    });
  }
  if (full || account.permissions.includes("games"))
    Object.assign(data, {
      games: await query(gamesSql + " where owner is null"),
      profiles: await query("select * from emulator_profiles"),
      versions: await query(
        "select v.* from game_versions v join games g on g.id=v.game where owner is null order by v.id desc",
      ),
      categories: await query("select * from game_categories"),
    });
  if (full || account.permissions.includes("support"))
    data.tickets = await query(
      "select * from support_tickets order by created desc",
    );
  res.json(data);
});
admin.post("/backups", async (req, res) => res.json(await backup()));
admin.post("/games/remove", async ({ body }, res) =>
  res.json(
    await tx(async (q) => {
      const version = id.parse(body.id);
      const [row] = await q(
        `select v.id from game_versions v join games g on g.id=v.game where v.id=$1 and owner is null and v.id<>current_id and not exists(select 1 from emulator_instances where version=v.id) for update of v,g`,
        [version],
      );
      check(row, "Versi aktif atau pernah dipakai oleh sesi", 409);
      await q("delete from game_files where version=$1", [version]);
      return q("delete from game_versions where id=$1", [version]);
    }),
  ),
);
admin.post("/roles", async ({ body }, res) => {
  const role = text.parse(body.name);
  check(role !== "superadmin");
  const permissions = z
    .array(z.enum(["games", "support"]))
    .parse(body.permissions);
  res.json(
    await query(
      "insert into roles values($1,$2) on conflict(name) do update set permissions=$2",
      [role, permissions],
    ),
  );
});
admin.post("/admins", async ({ body }, res) => {
  const { email, password } = auth.parse(body);
  check(body.role !== "superadmin");
  res.json(
    await query("insert into admins(email,hash,role) values($1,$2,$3)", [
      email,
      await argon2.hash(password),
      text.parse(body.role),
    ]),
  );
});
admin.post("/presets", async ({ body }, res) =>
  res.json(
    await tx(async (q) => {
      const value = z.boolean().parse(body.is_default);
      if (value) await q("update control_presets set is_default=false");
      return q(
        "insert into control_presets(name,config,is_default) values($1,$2,$3) on conflict(name) do update set config=$2,is_default=$3",
        [text.parse(body.name), controls.parse(body.config), value],
      );
    }),
  ),
);
admin.post("/afk-presets", async ({ body }, res) => {
  const { name, ...rest } = body;
  const p = pauseSchema.parse(rest);
  res.json(
    await query(
      "update afk_presets set start_time=$2,minutes=$3,zone=$4 where name=$1 returning *",
      [
        z.enum(["Naga", "Garuda", "Global"]).parse(name),
        p.start_time,
        p.minutes,
        p.zone,
      ],
    ),
  );
});
admin.post("/users/vnc-lock", async ({ body }, res) => {
  const uid = id.parse(body.id);
  await query("update users set vnc_ip_lock=$2 where id=$1", [
    uid,
    z.boolean().parse(body.lock),
  ]);
  disconnectExternal(uid);
  res.json({ ok: true });
});
admin.post(
  "/packages/voucher",
  rateLimit({ limit: 6, windowMs: 60000 }),
  async (req, res) => {
    await verify(req);
    const code = randomBytes(18).toString("base64url");
    const [v] = await query(
      "insert into rental_vouchers(digest,plan,aid) select $1,to_jsonb(p)||jsonb_build_object('addon',false),$2 from packages p where id=$3 and active returning expires",
      [hash(code), req.uid, id.parse(req.body.id)],
    );
    check(v, "Paket tidak aktif", 400);
    res.set("Cache-Control", "no-store").json({ code, expires: v.expires });
  },
);
admin.post("/packages", async ({ body }, res) => {
  const p = plan.parse(body);
  res.json(
    await query(
      body.id
        ? "update packages set name=$1,price=$2,days=$3,slots=$4,addon=$5,active=$6,afk_slots=$7 where id=$8"
        : "insert into packages(name,price,days,slots,addon,active,afk_slots) values($1,$2,$3,$4,$5,$6,$7)",
      [
        p.name,
        p.price,
        p.days,
        p.slots,
        false,
        p.active,
        p.afk_slots,
        ...(body.id ? [id.parse(body.id)] : []),
      ],
    ),
  );
});
admin.post("/users", async ({ body }, res) => {
  const uid = id.parse(body.id);
  await tx(async (q) => {
    if (body.pid) {
      const [p] = await q("select * from packages where id=$1", [
        id.parse(body.pid),
      ]);
      check(p);
      await grant(q, uid, { ...p, addon: false }, new Date());
    } else {
      await q("update users set suspended=$2 where id=$1", [
        uid,
        z.boolean().parse(body.suspended),
      ]);
      await q("delete from tokens where uid=$1", [uid]);
    }
  });
  if (!body.pid && body.suspended) {
    disconnectExternal(uid);
    await sweep();
  }
  res.json({ ok: true });
});
admin.post("/users/vpn", async ({ body }, res) => {
  const uid = id.parse(body.id);
  const peer = z.string().max(15).parse(body.ip).trim();
  if (peer) {
    let config;
    try {
      config = vpnConfig();
    } catch {
      /* Fail closed when WireGuard is not ready. */
    }
    check(
      validVpnPeer(config, peer),
      "Alamat VPN tidak valid atau WireGuard belum siap",
      400,
    );
  }
  const rows = await query(
    "update users set vpn_ip=$2::inet where id=$1 returning id",
    [uid, peer || null],
  );
  check(rows.length);
  disconnectExternal(uid);
  res.json({ ok: true });
});
admin.post("/games/upload", files, async (req, res) =>
  res.json(await upload(null, req.files, req.body)),
);
admin.post("/games/category", async ({ body }, res) =>
  res.json(
    await query("insert into game_categories values($1)", [
      text.parse(body.name),
    ]),
  ),
);
admin.post("/games/edit", async ({ body: b }, res) => {
  const updated = await query(
    `update games g set name=$2,description=$3,category=$4,current_id=$5,active=$6,
     template_profile=coalesce($7,g.template_profile), needs_network=coalesce($8,g.needs_network)
     where g.id=$1 and g.owner is null
     and exists(select 1 from game_versions v where v.id=$5 and v.game=g.id)
     and ($7::text is null or exists(select 1 from emulator_profiles p where p.name=$7))
     returning g.id`,
    [
      id.parse(b.id),
      text.parse(b.name),
      z.string().max(2000).parse(b.description),
      text.parse(b.category),
      id.parse(b.current_id),
      z.boolean().parse(b.active),
      text.optional().parse(b.template_profile) ?? null,
      z.boolean().optional().parse(b.needs_network) ?? null,
    ],
  );
  check(
    updated.length,
    "Game, versi, atau profil template tidak tersedia",
    409,
  );
  res.json(updated);
});
admin.post("/support", async ({ body }, res) =>
  res.json(
    await tx(async (q) => {
      const [{ uid }] = await q(
        "update support_tickets set answer=$2 where id=$1 returning uid",
        [id.parse(body.id), text.max(2000).parse(body.answer)],
      );
      return q("insert into notifications(uid,message) values($1,$2)", [
        uid,
        "Tiket #" + body.id + " sudah dijawab.",
      ]);
    }),
  ),
);
admin.post("/notifications", async ({ body }, res) =>
  res.json(
    await query(
      "insert into notifications(uid,message) select id,$1 from users",
      [text.parse(body.message)],
    ),
  ),
);
admin.post("/wallet/credit", async ({ uid, body }, res) =>
  res.json(
    await creditBalance(
      id.parse(body.id),
      uid,
      rupiah.parse(body.amount),
      text.parse(body.note),
      uuid.parse(body.requestId),
    ),
  ),
);
admin.post("/regions", async ({ account, body }, res) => {
  check(account.permissions.includes("*"));
  res.json(
    await createRegion(
      text.max(60).parse(body.name),
      id.max(100).parse(body.capacity),
    ),
  );
});
admin.post("/regions/invite", async ({ account, body }, res) => {
  check(account.permissions.includes("*"));
  res.json(await renewInvite(uuid.parse(body.id)));
});
admin.post("/instances", async ({ uid, body }, res) => {
  const customerId = body.customer === null ? null : id.parse(body.customer);
  const instance = await launch(
    customerId,
    id.parse(body.game),
    text.parse(body.profile),
    null,
    {
      afk: body.afk,
      creator: uid,
      adminOwner: customerId === null ? uid : null,
      region: body.region ? uuid.parse(body.region) : null,
    },
  );
  res.json(instance);
});
admin.post("/access", async ({ uid, body }, res) =>
  res.json(await access(uid, uuid.parse(body.id), true)),
);
admin.post("/instances/restart", async ({ body }, res) => {
  const key = uuid.parse(body.id);
  const [r] = await query("select * from emulator_instances where id=$1", [
    key,
  ]);
  check(r && r.state !== "Starting", "Sesi tidak tersedia", 409);
  if (!r.ended) await stop(key);
  res.json(await launch(r.uid, null, null, key, { adminOwner: r.admin_owner }));
});
admin.post("/instances/delete", async ({ account, body }, res) => {
  check(account.permissions.includes("*"));
  res.json(await deleteSession(uuid.parse(body.id)));
});
admin.post("/stop", async ({ body }, res) => {
  await stop(uuid.parse(body.id));
  res.json({ ok: true });
});
admin.get("/payment-events", async ({ account }, res) => {
  check(account.permissions.includes("*"), "Akses ditolak", 403);
  res.json(await deliveries());
});
admin.post("/payment-events/retry", async ({ account, body }, res) => {
  check(account.permissions.includes("*"), "Akses ditolak", 403);
  res.json(await requeue(body.event));
});
admin.post("/check", async ({ body }, res) =>
  res.json(await reconcile(uuid.parse(body.id), null)),
);
api.use((req, res) => res.sendStatus(404));
app.use((err, req, res, next) => {
  const bad =
    err instanceof z.ZodError ||
    err instanceof multer.MulterError ||
    err.code?.startsWith?.("23") ||
    err.code === "22P02";
  if (!bad && !err.status) console.error(err.code || err.name);
  res.status(bad ? 400 : err.status || 500).json({
    error:
      !req.admin && err.status === 503 && err.message?.startsWith("Provider:")
        ? "Layanan VPS belum tersedia"
        : bad
          ? "Data tidak valid atau sudah digunakan"
          : err.status && err.type === undefined
            ? err.message
            : "Permintaan tidak dapat diproses",
  });
});
for (const [admin, folder] of [
  [true, "admin"],
  [false, "frontend"],
]) {
  const serve = express.static(folder + "/dist");
  app.use((req, res, next) =>
    isAdmin(req) === admin
      ? serve(req, res, () =>
          res.sendFile(folder + "/dist/index.html", { root: process.cwd() }),
        )
      : next(),
  );
}
