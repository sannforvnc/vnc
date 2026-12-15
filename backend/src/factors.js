import {
  randomBytes,
  createHmac,
  createHash,
  timingSafeEqual,
} from "node:crypto";
import argon2 from "argon2";
import { z } from "zod";
import { rateLimit } from "express-rate-limit";
import { seal, unseal } from "./vps/crypto.js";
import { query, check, tx } from "./db.js";
const owner = (admin, id) => (admin ? "admin:" : "user:") + id;
const digest = (s) => createHash("sha256").update(s).digest("hex");
function base32(bytes) {
  const bits = [...bytes].map((n) => n.toString(2).padStart(8, "0")).join("");
  return bits
    .match(/.{5}/g)
    .map((b) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[parseInt(b, 2)])
    .join("");
}
export function otp(bytes, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", bytes).update(counter).digest();
  return String((h.readUInt32BE(h[19] & 15) & 0x7fffffff) % 1000000).padStart(
    6,
    "0",
  );
}
async function consume(q, key, factor, code) {
  check(
    typeof code === "string" && code.length <= 32,
    "Masukkan kode autentikator atau kode cadangan",
    401,
  );
  const bytes = Buffer.from(unseal(factor.secret, key), "base64"),
    now = Math.floor(Date.now() / 30000);
  for (const step of [now, now - 1, now + 1])
    if (
      step > Number(factor.last_step) &&
      /^\d{6}$/.test(code) &&
      timingSafeEqual(Buffer.from(otp(bytes, step)), Buffer.from(code))
    ) {
      await q("update factors set last_step=$2 where owner=$1", [key, step]);
      return;
    }
  check(
    factor.enabled && factor.recovery.includes(digest(code)),
    "Kode tidak valid atau sudah digunakan",
    401,
  );
  await q(
    "update factors set recovery=array_remove(recovery,$2) where owner=$1",
    [key, digest(code)],
  );
}
export async function requireFactor(admin, id, code) {
  const key = owner(admin, id);
  await tx(async (q) => {
    const [f] = await q(
      "select * from factors where owner=$1 and enabled for update",
      [key],
    );
    if (f) await consume(q, key, f, code);
  });
}
export function factors(api) {
  api.post(
    "/factor",
    rateLimit({ limit: 8, windowMs: 60000 }),
    async ({ uid, admin, body, token }, res) => {
      const key = owner(admin, uid),
        [account] = await query(
          admin
            ? "select hash from admins where id=$1"
            : "select hash from users where id=$1",
          [uid],
        );
      check(
        await argon2.verify(
          account.hash,
          z.string().max(128).parse(body.password),
        ),
        "Verifikasi gagal",
      );
      res.json(
        await tx(async (q) => {
          if (body.action === "begin") {
            const raw = randomBytes(20);
            check(
              (
                await q(
                  "insert into factors(owner,secret) values($1,$2) on conflict(owner) do update set secret=$2,created=now(),last_step=0 where not factors.enabled returning owner",
                  [key, seal(raw.toString("base64"), key)],
                )
              ).length,
              "2FA sudah aktif",
            );
            return { key: base32(raw) };
          }
          const [f] = await q(
            "select * from factors where owner=$1 and (enabled or created>now()-interval '10 minutes') for update",
            [key],
          );
          check(f, "Mulai pengaturan ulang");
          await consume(q, key, f, body.code);
          await q(
            admin
              ? "delete from tokens where aid=$1 and token<>$2"
              : "delete from tokens where uid=$1 and token<>$2",
            [uid, token],
          );
          if (admin)
            await q(
              "insert into audit_logs(aid,action) values($1,'Perubahan 2FA')",
              [uid],
            );
          if (body.action === "disable" && f.enabled) {
            await q("delete from factors where owner=$1", [key]);
            return { off: true };
          }
          check(!f.enabled && body.action === "confirm");
          const recovery = Array.from({ length: 6 }, () =>
            randomBytes(10).toString("hex"),
          );
          await q(
            "update factors set enabled=true,recovery=$2 where owner=$1",
            [key, recovery.map(digest)],
          );
          return { recovery };
        }),
      );
    },
  );
}
export function reset(api, isAdmin) {
  api.post(
    "/forgot",
    rateLimit({ windowMs: 900000, limit: 5 }),
    async (req, res) => {
      const { email, code, password } = z
          .object({
            email: z.email().max(254).toLowerCase(),
            code: z.string().max(64).optional(),
            password: z.string().min(12).max(128).optional(),
          })
          .parse(req.body),
        admin = isAdmin(req),
        [a] = await query(
          admin
            ? "select id from admins where email=$1"
            : "select id from users where email=$1 and not suspended",
          [email],
        );
      const key = owner(admin, a?.id);
      if (password) {
        await tx(async (q) => {
          check(
            a &&
              code &&
              (
                await q(
                  "delete from reset_codes where owner=$1 and digest=$2 and expires>now() returning owner",
                  [key, digest(code)],
                )
              ).length,
            "Kode tidak valid atau kedaluwarsa",
          );
          await q(
            admin
              ? "update admins set hash=$2 where id=$1"
              : "update users set hash=$2 where id=$1",
            [a.id, await argon2.hash(password)],
          );
          await q(
            admin
              ? "delete from tokens where aid=$1"
              : "delete from tokens where uid=$1",
            [a.id],
          );
          if (admin)
            await q(
              "insert into audit_logs(aid,action) values($1,'Pemulihan akun')",
              [a.id],
            );
        });
        return res.json({ ok: true });
      }
      const bot = process.env.TELEGRAM_BOT_TOKEN,
        chat = process.env[`TELEGRAM_${admin ? "ADMIN" : "USER"}_${a?.id}`];
      res.json({ ok: true });
      if (!a || !bot || !/^\d+$/.test(chat)) return;
      try {
        const secret = randomBytes(18).toString("base64url");
        const issued = await query(
          "insert into reset_codes values($1,$2,now()+interval '10 min') on conflict(owner) do update set digest=$2,expires=excluded.expires where reset_codes.expires<now()+interval '8 min' returning owner",
          [key, digest(secret)],
        );
        if (issued.length)
          await fetch(`https://api.telegram.org/bot${bot}/sendMessage`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              chat_id: chat,
              text: `Kode pemulihan ZetaVNC (10 menit): ${secret}. Jangan bagikan.`,
            }),
            redirect: "error",
            signal: AbortSignal.timeout(6000),
          });
      } catch {
        console.warn("Pemulihan akun tidak terkirim");
      }
    },
  );
}
