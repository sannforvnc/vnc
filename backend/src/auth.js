import { createHash, randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import argon2 from "argon2";
import { rateLimit, ipKeyGenerator } from "express-rate-limit";
import { z } from "zod";
import { createRemoteJWKSet, jwtVerify, customFetch } from "jose";
import { check, tx } from "./db.js";
import { guardedLogin } from "./edge.js";
import { requireFactor } from "./factors.js";
import { consume, issue, enqueue } from "./mail/queue.js";
const emailSchema = z.email().max(254).toLowerCase(),
  password = z.string().min(12).max(128);
const digest = (s) =>
  createHash("sha256")
    .update(s || "")
    .digest("hex");
const keys = createRemoteJWKSet(
  new URL(
    "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com",
  ),
  { [customFetch]: (...args) => fetch(...args) },
);
export function googleEnabled() {
  const env = process.env;
  return !!(
    env.FIREBASE_PROJECT_ID &&
    env.VITE_FIREBASE_PROJECT_ID === env.FIREBASE_PROJECT_ID &&
    env.VITE_FIREBASE_API_KEY &&
    env.VITE_FIREBASE_APP_ID &&
    env.VITE_FIREBASE_AUTH_DOMAIN
  );
}
export async function googleIdentity(token, jwks = keys) {
  const project = process.env.FIREBASE_PROJECT_ID;
  try {
    const { payload: p } = await jwtVerify(token, jwks, {
      issuer: "https://securetoken.google.com/" + project,
      audience: project,
      algorithms: ["RS256"],
      requiredClaims: ["exp", "iat", "sub", "auth_time"],
    });
    const now = Date.now() / 1000;
    if (
      project &&
      p.aud === project &&
      p.iat <= now &&
      Number.isInteger(p.auth_time) &&
      p.auth_time > 0 &&
      p.auth_time <= p.iat &&
      now - p.auth_time <= 3600 &&
      typeof p.sub === "string" &&
      p.sub.length > 0 &&
      p.sub.length <= 128 &&
      p.email_verified === true &&
      p.firebase?.sign_in_provider === "google.com"
    )
      return {
        email: emailSchema.parse(p.email),
        sub: p.sub,
        name: String(p.name || p.email).slice(0, 150),
      };
  } catch {}
  check(false, "Bukti Google tidak valid", 401);
}
async function session(q, req, account, admin = false) {
  await requireFactor(admin, account.id, req.body.otp, q);
  const token = randomBytes(32).toString("hex"),
    device = req.get("user-agent")?.slice(0, 240) || "";
  if (!admin) {
    if (
      account.email_verified_at &&
      !(
        await q(
          "select 1 from tokens where uid=$1 and device=$2 and expires>now()",
          [account.id, device],
        )
      ).length
    )
      await enqueue(q, account, "device");
    await q(
      "insert into notifications(uid,message) values($1,'Login baru ke akun Anda. Jika bukan Anda, keluar dari semua perangkat.')",
      [account.id],
    );
  } else
    await q("insert into audit_logs(aid,action) values($1,'Login')", [
      account.id,
    ]);
  await q("delete from tokens where token=$1", [
    digest(req.cookies?.[admin ? "admin" : "customer"]),
  ]);
  const remember = !admin && req.body.remember === true;
  await q(
    "insert into tokens(token,uid,aid,device,expires,absolute_end) values($1,$2,$3,$4,now()+case when $5 then interval '720 hours' else interval '12 hours' end,case when $5 then now()+interval '2160 hours' end)",
    [
      digest(token),
      admin ? null : account.id,
      admin ? account.id : null,
      device,
      remember,
    ],
  );
  return { token, remember };
}
export function sessionCookie(res, token, admin, maxAge) {
  res.cookie(admin ? "admin" : "customer", token, {
    httpOnly: true,
    sameSite: admin ? "strict" : "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge,
  });
}
function cookie(res, { token, remember }, admin = false) {
  sessionCookie(res, token, admin, remember ? 2592000000 : 43200000);
  res.json({ ok: true });
}
async function revoke(q, id) {
  await q("delete from tokens where uid=$1", [id]);
  await q(
    "update email_codes set used_at=now() where uid=$1 and used_at is null",
    [id],
  );
}
async function verified(q, user) {
  if (!user.email_verified_at) {
    await q("update users set email_verified_at=now() where id=$1", [user.id]);
    await enqueue(q, user, "welcome");
  }
}
export function authentication(api, isAdmin) {
  api.get("/config", (req, res) =>
    res.json({ googleLogin: !isAdmin(req) && googleEnabled() }),
  );
  const requests = [
    "/register",
    "/forgot-password",
    "/resend-verification",
    "/request-login-code",
  ];
  const routes = [
    ...requests,
    "/login",
    "/verify-email",
    "/reset-password",
    "/login-code",
    "/auth/google",
  ];
  api.post(
    routes,
    rateLimit({ limit: 30, windowMs: 60000 }),
    rateLimit({
      limit: 12,
      windowMs: 60000,
      keyGenerator: (r) =>
        r.path +
        ":" +
        (r.body?.email
          ? digest(String(r.body.email).toLowerCase())
          : ipKeyGenerator(r.ip)),
    }),
    async (req, res, next) => {
      check(!isAdmin(req) || req.path === "/login");
      next();
    },
  );
  api.post(requests, async (req, res) => {
    const start = Date.now(),
      email = emailSchema.parse(req.body.email),
      reg = req.path === "/register";
    const hash = reg
      ? await argon2.hash(password.parse(req.body.password))
      : null;
    await tx(async (q) => {
      let created;
      if (reg)
        [created] = await q(
          "insert into users(name,email,hash) values($1,$2,$3) on conflict do nothing returning id",
          [z.string().trim().min(1).max(150).parse(req.body.name), email, hash],
        );
      const [u] = await q(
        "select * from users where email=$1 and not suspended for update",
        [email],
      );
      if (!u) return;
      if (reg && !created) {
        if (
          !(
            await q(
              "select 1 from email_queue where uid=$1 and kind='existing' and created>now()-interval '1 hour'",
              [u.id],
            )
          ).length
        )
          await enqueue(q, u, "existing");
      } else if (req.path === "/forgot-password")
        await issue(q, u, "reset", req.ip);
      else if (req.path === "/request-login-code")
        await issue(q, u, "login", req.ip);
      else if (!u.email_verified_at) await issue(q, u, "verify", req.ip);
    });
    await delay(Math.max(0, (reg ? 650 : 220) - (Date.now() - start)));
    res.json({ ok: true });
  });
  api.post("/login", async (req, res) => {
    const email = emailSchema.parse(req.body.email),
      pass = password.parse(req.body.password),
      admin = isAdmin(req);
    let token;
    await guardedLogin(digest(admin + ":" + email), async () => {
      token = await tx(async (q) => {
        const [user] = await q(
          admin
            ? "select * from admins where email=$1 for update"
            : "select * from users where email=$1 and not suspended for update",
          [email],
        );
        check(
          user?.hash && (await argon2.verify(user.hash, pass)),
          "Email atau kata sandi salah",
          401,
        );
        if (!admin && !user.legacy_email && !user.email_verified_at)
          return null;
        return session(q, req, user, admin);
      });
    });
    if (!token)
      return res
        .status(403)
        .json({ needsVerification: true, error: "Verifikasi email dahulu" });
    cookie(res, token, admin);
  });
  api.post(
    ["/verify-email", "/reset-password", "/login-code"],
    async (req, res) => {
      const { code, link } = req.body,
        email = emailSchema.parse(req.body.email);
      const purpose =
        req.path === "/reset-password"
          ? "reset"
          : req.path === "/login-code"
            ? "login"
            : "verify";
      const token = await tx(async (q) => {
        const [u] = await q(
          "select * from users where email=$1 and not suspended for update",
          [email],
        );
        if (
          !u ||
          !(await consume(q, u, purpose, code, purpose === "reset" && link))
        )
          return null;
        if (purpose === "reset") {
          await q("update users set hash=$2 where id=$1", [
            u.id,
            await argon2.hash(password.parse(req.body.password)),
          ]);
          await revoke(q, u.id);
          await verified(q, u);
          await enqueue(q, u, "changed");
          return true;
        }
        if (purpose === "login" && !u.email_verified_at && !u.legacy_email) {
          // Ownership proven by inbox, not by the password chosen at pending registration.
          await q("update users set hash=null where id=$1", [u.id]);
          await revoke(q, u.id);
        }
        await verified(q, u);
        return session(q, req, u);
      });
      check(token, "Kode tidak valid atau kedaluwarsa");
      if (token === true) return res.json({ ok: true });
      cookie(res, token);
    },
  );
  api.post(
    "/auth/google",
    async (req, res, next) => {
      check(googleEnabled(), "Google belum tersedia", 503);
      req.google = await googleIdentity(
        z.string().max(12000).parse(req.body.idToken),
      );
      next();
    },
    rateLimit({
      limit: 10,
      windowMs: 60000,
      keyGenerator: (r) => digest(r.google.sub),
    }),
    async (req, res) => {
      const g = req.google;
      const token = await tx(async (q) => {
        await q("select pg_advisory_xact_lock(326,hashtext($1))", [g.email]);
        let [u] = await q(
          "select * from users where email=$1 or google_sub=$2 order by google_sub nulls last for update",
          [g.email, g.sub],
        );
        if (!u) {
          [u] = await q(
            "insert into users(name,email,google_sub,email_verified_at) values($1,$2,$3,now()) returning *",
            [g.name, g.email, g.sub],
          );
          await enqueue(q, u, "welcome");
        } else {
          check(
            !u.suspended &&
              u.email === g.email &&
              (!u.google_sub || u.google_sub === g.sub),
          );
          if (!u.google_sub) {
            if (u.email_verified_at) {
              if (!req.body.password && !req.body.code) {
                await issue(q, u, "login", req.ip, "link-google");
                return "link";
              }
              if (req.body.password)
                check(
                  u.hash &&
                    (await argon2.verify(
                      u.hash,
                      password.parse(req.body.password),
                    )),
                  "Sandi salah",
                  401,
                );
              else if (!(await consume(q, u, "link-google", req.body.code)))
                return null;
            } else {
              await revoke(q, u.id);
              await q("update users set hash=null where id=$1", [u.id]);
              await verified(q, u);
            }
            await q("update users set google_sub=$2 where id=$1", [
              u.id,
              g.sub,
            ]);
          }
        }
        return session(q, req, u);
      });
      if (token === "link") return res.json({ linkRequired: true });
      check(token, "Kode tidak valid");
      cookie(res, token);
    },
  );
}
