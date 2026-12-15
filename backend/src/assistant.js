import { z } from "zod";
import { query } from "./db.js";
const int = (max, min = 1) => z.number().int().min(min).max(max);
const rule = z
  .object({
    bar: z
      .object({
        x: int(999, 0),
        y: int(999, 0),
        width: int(999, 10),
        rgb: z.string().regex(/^[0-9a-f]{6}$/i),
      })
      .strict()
      .nullish(),
    threshold: int(100),
    key: int(57, 48),
    cooldown: int(3600),
    limit: int(360),
    attempts: int(10),
  })
  .strict()
  .nullish();
const name = z
  .string()
  .trim()
  .min(1)
  .max(48)
  .regex(/^[^\p{Cc}]+$/u);
const step = z
  .object({ key: z.union([int(57, 48), int(-1, -4)]), wait: int(30000, 60) })
  .strict();
export const assistantFields = {
  hp: rule,
  mp: rule,
  attention: int(60).default(3),
  route: name.nullish(),
  routes: z
    .array(
      z
        .object({ name, zone: name, steps: z.array(step).min(1).max(100) })
        .strict(),
    )
    .max(5)
    .default([]),
  routeAttempts: int(5).default(2),
};
export const warning = "Hantu muncul, masukkan kode";
export async function notify(item, message) {
  if (item.uid)
    await query("insert into notifications(uid,message) values($1,$2)", [
      item.uid,
      message,
    ]);
  const token = process.env.TELEGRAM_BOT_TOKEN,
    chat =
      process.env[
        item.uid
          ? `TELEGRAM_USER_${item.uid}`
          : `TELEGRAM_ADMIN_${item.adminOwner}`
      ];
  if (!token || !chat) return;
  try {
    const res = await fetch(
      `https://api.telegram.org/bot${token}/sendMessage`,
      {
        method: "POST",
        redirect: "error",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chat_id: chat,
          text: `ZetaVNC · ${message}`,
          disable_notification: false,
        }),
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!res.ok) throw Error();
  } catch {
    console.warn("Peringatan Telegram gagal dikirim");
  }
}
export function ghost(c, a, s, now, alert) {
  if (s.ghost && !a.ghostSince) {
    a.ghostSince = now;
    alert(warning);
  }
  if (!a.ghostSince) return false;
  a.canResume = s.clear || s.ghost === false;
  a.urgent = now - a.ghostSince >= c.attention * 60000;
  return true;
}
// Evaluate HP before MP. Never consume on missing, stale or ambiguous readings.
export function heal(c, a, s, now) {
  for (const key of ["hp", "mp"]) {
    const rule = c[key];
    if (!rule) continue;
    const h = (a[key] ??= { uses: [], tries: 0 });
    if (s.empty) {
      a.reason = key.toUpperCase() + " kritis / item habis";
      return "attention";
    }
    if (!(s[key] >= 0)) {
      if (h.tries) {
        if (now - h.uses.at(-1) > Math.max(30000, rule.cooldown * 1000)) {
          a.reason = key.toUpperCase() + " tidak terbaca";
          return "attention";
        }
        return "wait";
      }
      continue;
    }
    if (s[key] >= rule.threshold) {
      h.tries = 0;
      continue;
    }
    h.uses = h.uses.filter((t) => now - t < 3600000);
    if (now < h.uses.at(-1) + rule.cooldown * 1000) return "wait";
    if (h.tries >= rule.attempts || h.uses.length >= rule.limit) {
      a.reason = key.toUpperCase() + " kritis / item habis";
      return "attention";
    }
    h.uses.push(now);
    h.tries++;
    return key;
  }
}
export function travel(c, a, s, now) {
  const route = c.routes?.find((r) => r.name === c.route),
    r = a.travel;
  if (!r || !route) return;
  if (s.arrived) {
    delete a.travel;
    return "hunt";
  }
  if (now < r.at) return "wait";
  if (r.index >= route.steps.length) {
    if (++r.failures >= c.routeAttempts) {
      a.reason = "Rute gagal: zona tujuan belum terdeteksi";
      return "attention";
    }
    r.index = 0;
    r.at = now + route.steps[0].wait;
    return "wait";
  }
  const step = route.steps[r.index++];
  r.at = now + (route.steps[r.index]?.wait ?? 4000);
  r.key = step.key;
  return "route";
}
