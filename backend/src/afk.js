import { assistantFields, ghost, heal, travel, notify } from "./assistant.js";
import { z } from "zod";
import { check, query } from "./db.js";
export const pauseSchema = z
  .object({
    start_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    minutes: z.coerce.number().int().min(1).max(1439),
    zone: z
      .string()
      .max(64)
      .refine((v) => {
        try {
          new Intl.DateTimeFormat("en", { timeZone: v });
          return true;
        } catch {
          return false;
        }
      }),
  })
  .strict();
const pixel = z
  .object({
    x: z.number().int().min(0).max(999),
    y: z.number().int().min(0).max(999),
    rgb: z.string().regex(/^[0-9a-fA-F]{6}$/),
    signal: z.enum(["revive", "disconnect", "login"]),
  })
  .strict();
export const afkSchema = z
  .object({
    ...assistantFields,
    pixel: pixel.nullish(),
    mode: z.enum(["normal", "kill", "revive", "relog"]),
    slot: z.number().int().min(1).max(3).default(1),
    sequence: z
      .string()
      .regex(/^[5123]{1,12}$/)
      .default("52"),
    pause: pauseSchema.nullish(),
    limit: z.number().int().min(1).max(60).default(10),
    attempts: z.number().int().min(1).max(10).default(5),
    freeze: z.number().int().min(1).max(120).default(10),
  })
  .strict();
export function paused(p, date = new Date()) {
  if (!p) return false;
  const [h, m] = new Intl.DateTimeFormat("en-GB", {
    timeZone: p.zone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .format(date)
    .split(":")
    .map(Number);
  const [a, b] = p.start_time.split(":").map(Number);
  return (1440 + (h - a) * 60 + m - b) % 1440 < p.minutes;
}
export const backoff = (n) => Math.min(300000, 10000 * 2 ** n);
export async function checkSlots(q, uid, id, config) {
  if (!uid || config.mode === "normal") return;
  const [r] = await q(
    `select coalesce((select afk_slots from current_rental where uid=$1 and expires>now()),case when exists(select 1 from emulator_instances where id=$2 and created_by_admin is not null) then 1 else 0 end) > (select count(*) from emulator_instances where uid=$1 and id<>$2 and ended is null and afk->>'mode'<>'normal') ok`,
    [uid, id],
  );
  check(r.ok, "Kuota AFK paket sudah penuh", 409);
}
// Keep a single bounded, serialized tunnel instead of starting Docker for every key.
export function agentChannel(open) {
  let proc,
    pending,
    tail = "",
    closed = false,
    queue = Promise.resolve();
  function discard(p) {
    if (!p || proc !== p) return;
    proc = null;
    tail = "";
    p.kill();
    if (pending) {
      clearTimeout(pending.timer);
      pending.reject(
        Object.assign(Error("Agen emulator tidak merespons"), { status: 503 }),
      );
      pending = null;
    }
  }
  function request(body) {
    return new Promise((resolve, reject) => {
      check(!closed);
      const line = JSON.stringify(body);
      check(Buffer.byteLength(line) <= 4096);
      if (!proc) {
        const p = (proc = open());
        for (const stream of [p, p.stdin, p.stdout, p.stderr])
          stream.on("error", () => discard(p));
        p.on("close", () => discard(p));
        p.stderr.resume();
        p.stdout.on("data", (chunk) => {
          if (p !== proc) return;
          tail += chunk;
          if (!pending || tail.length > 4096) return discard(p);
          if (!tail.includes("\n")) return;
          try {
            const value = JSON.parse(tail);
            tail = "";
            clearTimeout(pending.timer);
            pending.resolve(value);
            pending = null;
          } catch {
            discard(p);
          }
        });
      }
      const p = proc;
      pending = {
        resolve,
        reject,
        timer: setTimeout(() => discard(p), body.type ? 9000 : 2500),
      };
      p.stdin.write(line + "\n");
    });
  }
  return {
    send(body) {
      const result = queue.then(() => request(body));
      queue = result.catch(() => {});
      return result;
    },
    close() {
      closed = true;
      discard(proc);
    },
  };
}
export function decide(c, a, state, now) {
  if (a.ghostSince || state.ghost) return "ghost";
  if (c.mode === "normal" || a.reason) return null;
  if (paused(c.pause, new Date(now))) return "pause";
  if (state.focus) return "input";
  if (state.signal === "revive" && c.mode !== "kill") {
    a.times = (a.times || []).filter((t) => now - t < 3600000);
    if (now < (a.confirmed || 0) + 3000) return "wait";
    if (a.times.length >= c.limit) {
      a.reason = "Batas revive per jam";
      return "attention";
    }
    a.confirmed = now;
    a.times.push(now);
    a.revives = (a.revives || 0) + 1;
    return "revive";
  }
  if (c.mode === "relog" && ["disconnect", "login"].includes(state.signal)) {
    if (now < a.next) return "wait";
    if ((a.tries || 0) >= c.attempts) {
      a.reason = "Batas percobaan masuk";
      return "attention";
    }
    a.next = now + backoff(a.tries || 0);
    a.tries = (a.tries || 0) + 1;
    a.relogs = (a.relogs || 0) + 1;
    return "relog";
  }
  if (a.next && now < a.next) return "wait";
  a.tries = 0;
  return heal(c, a, state, now) || travel(c, a, state, now) || "hunt";
}
export function supervise(item, id, send) {
  const a = item.activity;
  let last = Date.now(),
    frame,
    idx = 0,
    lastSave = "",
    lastProbe = 0,
    zone,
    configured;
  const save = async () => {
    const str = JSON.stringify(a);
    if (str !== lastSave) {
      await query("update emulator_instances set activity=$2 where id=$1", [
        id,
        str,
      ]);
      lastSave = str;
    }
  };
  async function tick() {
    const c = item.afk,
      now = Date.now();
    let delay = 1000;
    try {
      if (item.closed) return;
      if (now < item.bootUntil) {
        last = now;
        configured = zone = undefined;
        lastProbe = 0;
        item.action = "restart";
        return;
      }
      const alert = (message) =>
        notify(item, message).catch(() => console.warn("Notifikasi AFK gagal"));
      const active = c.mode !== "normal" && !a.reason;
      if (!active || paused(c.pause)) {
        last = now;
        item.action = active ? "pause" : a.reason ? "attention" : "normal";
        if (c.mode === "normal" && (!item.watching || item.watching < now))
          delay = 2000;
      }
      if (configured !== c) {
        for (const stat of ["hp", "mp"]) {
          const bar = c[stat]?.bar;
          if (bar || configured?.[stat]?.bar)
            check(
              (
                await send({
                  bar: bar
                    ? `${stat},${bar.x},${bar.y},${bar.width},${bar.rgb}`
                    : `${stat},0,0,0,000000`,
                })
              ).ok,
            );
        }
        configured = c;
        lastProbe = 0;
      }
      const route = c.routes.find((r) => r.name === c.route);
      if (route?.zone !== zone) {
        check(
          (
            await send({
              zone: Buffer.from(route?.zone || "").toString("base64"),
            })
          ).ok,
        );
        zone = route?.zone;
        lastProbe = 0;
      }
      if (now - lastProbe >= 900 || a.ghostSince) {
        item.status = z
          .object({
            ghost: z.boolean(),
            clear: z.boolean(),
            arrived: z.boolean(),
            empty: z.boolean(),
            hp: z.number(),
            mp: z.number(),
            focus: z.boolean(),
            signal: z.enum(["", "revive", "disconnect", "login"]),
            frame: z.number().int(),
          })
          .parse(
            await send(
              c.pixel
                ? {
                    sample: `${c.pixel.x},${c.pixel.y},${c.pixel.rgb},${c.pixel.signal}`,
                  }
                : { status: true },
            ),
          );
        lastProbe = now;
        item.missing = 0;
      }
      if (item.closed || c !== item.afk) return;
      if (ghost(c, a, item.status, now, alert)) {
        item.action = "ghost";
        item.stuck = false;
        last = now;
        await save();
        return;
      }
      if (!active || item.closed || c !== item.afk || item.typing) return;
      const state = item.status;
      if (frame !== state.frame || state.focus) {
        frame = state.frame;
        last = now;
      }
      const action = (item.action = decide(c, a, state, now));
      if (action === "pause" || action === "input" || action === "wait")
        last = now;
      if (action === "hunt" && now - last > c.freeze * 60000) item.stuck = true;
      if (action === "attention") alert(a.reason);
      if ((action === "revive" || action === "relog") && route)
        a.travel = {
          index: 0,
          at: now + 3000 + route.steps[0].wait,
          failures: 0,
        };
      const keys =
        action === "route"
          ? [a.travel.key]
          : action === "hp" || action === "mp"
            ? [c[action].key]
            : action === "hunt"
              ? [c.sequence.charCodeAt(idx++ % c.sequence.length)]
              : action === "revive"
                ? [53]
                : action === "relog"
                  ? [53, ...Array(c.slot - 1).fill(-2), 53]
                  : [];
      for (const key of keys) {
        if (
          item.closed ||
          item.typing ||
          item.afk !== c ||
          paused(c.pause) ||
          item.stuck
        )
          break;
        const reply = await send({ key });
        if (reply.ghost) {
          ghost(c, a, reply, Date.now(), alert);
          item.stuck = false;
          item.action = "ghost";
          lastProbe = 0;
          break;
        }
        if (!reply.ok) break;
        if (action === "relog") await new Promise((r) => setTimeout(r, 750));
      }
      if (
        a.travel &&
        !a.reason &&
        !a.ghostSince &&
        action !== "pause" &&
        action !== "input"
      )
        delay = Math.max(60, Math.min(500, a.travel.at - Date.now() || 300));
      if (action === "hunt") delay = 300 + Math.random() * 600;
      await save();
    } catch {
      item.status = null;
      configured = zone = undefined;
      lastProbe = 0;
      if (
        c.mode !== "normal" &&
        !paused(c.pause) &&
        !a.ghostSince &&
        !a.reason &&
        (item.missing = (item.missing || 0) + 1) >= 3
      )
        item.stuck = true;
    } finally {
      if (!item.closed) item.timer = setTimeout(tick, delay).unref();
    }
  }
  tick();
}
