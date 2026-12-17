import { query, check } from "./db.js";
import { z } from "zod";
import { rateLimit } from "express-rate-limit";
export const protectedRoutes = [
  "/login",
  "/register",
  "/purchase",
  "/wallet/topup",
  "/wallet/buy",
  "/verify-email",
  "/forgot-password",
  "/reset-password",
  "/request-login-code",
  "/login-code",
  "/resend-verification",
  "/auth/google",
  "/account/change",
  "/voucher",
  "/vps/renew",
  "/account-order",
];
export async function verify(req, send = fetch) {
  check(!req.body?.website, "Formulir ditolak", 400);
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret && !process.env.TURNSTILE_SITE_KEY) return;
  check(
    secret && process.env.TURNSTILE_SITE_KEY,
    "Konfigurasi verifikasi belum lengkap",
    503,
  );
  const response = req.body?.challenge;
  check(
    typeof response === "string" &&
      response.length > 0 &&
      response.length <= 2048,
    "Selesaikan verifikasi",
    403,
  );
  let data;
  try {
    const r = await send(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        body: new URLSearchParams({ secret, response, remoteip: req.ip }),
        signal: AbortSignal.timeout(6000),
        redirect: "error",
      },
    );
    if (r.ok) data = await r.json();
  } catch {}
  check(
    data?.success === true &&
      data.hostname === req.headers.host.split(":")[0] &&
      data.action === req.path.slice(1).replaceAll("/", "_"),
    "Verifikasi gagal, coba lagi",
    403,
  );
  delete req.body.challenge;
}
export function protect(api) {
  api.get("/challenge", (req, res) =>
    res.json({ site: process.env.TURNSTILE_SITE_KEY || "" }),
  );
  api.post(
    protectedRoutes,
    rateLimit({ windowMs: 60000, limit: 35 }),
    async (req, res, next) => {
      await verify(req);
      next();
    },
  );
}
export function edge(admin) {
  admin.get("/cloud/edge", async (req, res) =>
    res.json({
      ...(await query("select * from edge_policy"))[0],
      proxied:
        process.env.NODE_ENV === "production" && req.get("X-Zeta-Edge") === "1",
      bot: !!(
        process.env.TURNSTILE_SECRET_KEY && process.env.TURNSTILE_SITE_KEY
      ),
    }),
  );
  admin.post("/cloud/edge", async ({ body }, res) => {
    await query("update edge_policy set enabled=$1,requested=now()", [
      z.boolean().parse(body.enabled),
    ]);
    res.json({ ok: true });
  });
  admin.post("/cloud/update", async ({ body }, res) => {
    await query("insert into service_updates(message) values($1)", [
      z.string().trim().min(4).max(300).parse(body.message),
    ]);
    res.json({ ok: true });
  });
}
// Shared across IPs and application restarts. Store only the hashed identity.
export async function guardedLogin(key, authenticate) {
  const [blocked] = await query(
    "select 1 from login_limits where account_key=$1 and blocked_until>now()",
    [key],
  );
  check(!blocked, "Terlalu banyak percobaan. Tunggu sebelum masuk lagi.", 429);
  try {
    await authenticate();
  } catch (e) {
    if (e.status === 401) {
      const [attempt] = await query(
        `insert into login_limits values($1,1,now(),null) on conflict(account_key) do update set failures=case when login_limits.updated<now()-interval '1 hour' then 1 else login_limits.failures+1 end,updated=now(),blocked_until=case when login_limits.updated>=now()-interval '1 hour' and login_limits.failures>=4 then now()+make_interval(secs=>least(900,30*power(2,least(login_limits.failures-4,5)))) end returning failures`,
        [key],
      );
      if (attempt.failures === 5)
        await query(
          "insert into audit_logs(action) values('Peringatan: lima kegagalan login pada satu akun')",
        );
    }
    throw e;
  }
  await query("delete from login_limits where account_key=$1", [key]);
}
