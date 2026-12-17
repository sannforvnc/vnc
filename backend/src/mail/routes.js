import { timingSafeEqual, createHash, randomUUID } from "node:crypto";
import { resolveCname, resolveTxt } from "node:dns/promises";
import tls from "node:tls";
import { z } from "zod";
import { query, tx, check } from "../db.js";
import { key, senderDomain, validate, saveKey } from "./provider.js";
import { issue, consume } from "./queue.js";
import { requireFactor } from "../factors.js";
const digest = (s) => createHash("sha256").update(s).digest();
export async function webhook(req, res) {
  const secret = process.env.SMTP2GO_WEBHOOK_SECRET;
  check(
    secret &&
      timingSafeEqual(
        digest(req.get("authorization") || ""),
        digest("Bearer " + secret),
      ),
  );
  for (const event of [].concat(req.body)) {
    if (!["bounce", "spam", "unsubscribe"].includes(event?.event)) continue;
    const email = z.email().max(254).toLowerCase().parse(event.rcpt);
    await query(
      "insert into email_suppressions(email,reason) values($1,$2) on conflict(email) do update set reason=excluded.reason,created=now() where excluded.reason<>'unsubscribe'",
      [email, event.event],
    );
  }
  res.json({ ok: true });
}
const txt = async (host) =>
  (await resolveTxt(host).catch(() => [])).map((r) => r.join(""));
export async function dnsStatus(apiKey, domain) {
  const entry = apiKey
    ? await senderDomain(apiKey, domain).catch(() => null)
    : null;
  const d = entry?.domain,
    selector = d?.dkim_selector || process.env.MAIL_DKIM_SELECTOR,
    path = d?.rpath_selector || process.env.MAIL_RETURN_SELECTOR;
  const rp = path && path + "." + domain,
    dkim = selector && selector + "._domainkey." + domain;
  const names = [
    [rp, d?.rpath_value],
    [dkim, d?.dkim_value],
    [
      entry?.trackers?.[0]?.fulldomain || process.env.MAIL_TRACK_HOST,
      entry?.trackers?.[0]?.cname_value,
    ],
  ];
  const cnames = await Promise.all(
    names.map(async ([name, target]) => ({
      name,
      target,
      records: name ? await resolveCname(name).catch(() => []) : [],
    })),
  );
  return {
    SPF: (await txt(rp || domain)).some((t) => /^v=spf1/i.test(t)),
    DKIM: !!dkim && (await txt(dkim)).some((t) => /p=\S+/.test(t)),
    DMARC: (await txt("_dmarc." + domain)).some((t) => /^v=DMARC1/i.test(t)),
    cnames,
    verified: d ? d.dkim_verified && d.rpath_verified : null,
  };
}
async function monitor(host) {
  const cert = new Promise((resolve) => {
    const s = tls.connect(
      { host, servername: host, port: 443, rejectUnauthorized: false },
      () => {
        resolve({
          until: s.getPeerCertificate().valid_to,
          trusted: s.authorized,
        });
        s.destroy();
      },
    );
    s.setTimeout(4500, () => s.destroy());
    s.on("error", () => s.destroy());
    s.on("close", () => resolve(null));
  });
  const zone = host
    .split(".")
    .slice(host.endsWith(".my.id") ? -3 : -2)
    .join(".");
  const rdap = fetch("https://rdap.org/domain/" + zone, {
    signal: AbortSignal.timeout(5000),
  })
    .then((r) => r.json())
    .then(
      (d) => d.events.find((e) => e.eventAction === "expiration")?.eventDate,
    )
    .catch(() => null);
  return { host, zone, expires: await rdap, certificate: await cert };
}
const prefs = z.object({
  lang: z.enum(["id", "en"]),
  reminders: z.boolean(),
  receipts: z.boolean(),
  announcements: z.boolean(),
  servers: z.boolean(),
});
export function emailRoutes(customer, admin) {
  customer.get("/account", async ({ uid, token }, res) =>
    res.json({
      sessions: await query(
        "select session_id,device,expires,token=$2 as current from tokens where uid=$1 and expires>now()",
        [uid, token],
      ),
      prefs: (await query("select * from email_prefs where uid=$1", [uid]))[0],
    }),
  );
  customer.post("/account/revoke", async ({ uid, body }, res) => {
    await query("delete from tokens where uid=$1 and session_id=$2", [
      uid,
      z.uuid().parse(body.id),
    ]);
    res.json({ ok: true });
  });
  customer.post("/account/preferences", async ({ uid, body }, res) => {
    const p = prefs.parse(body);
    await query(
      "insert into email_prefs values($1,$2,$3,$4,$5,$6) on conflict(uid) do update set lang=$2,reminders=$3,receipts=$4,announcements=$5,servers=$6",
      [uid, p.lang, p.reminders, p.receipts, p.announcements, p.servers],
    );
    res.json({ ok: true });
  });
  customer.post("/account/change", async ({ uid, ip, body, account }, res) => {
    const remove = body.action === "delete",
      next = remove ? null : z.email().max(254).toLowerCase().parse(body.email);
    check(next !== account.email);
    const ok = await tx(async (q) => {
      const [u] = await q(
        "select * from users where id=$1 and email=$2 and not suspended for update",
        [uid, account.email],
      );
      check(u);
      const scope = remove ? "delete" : "old-email:" + next;
      if (!body.code) {
        check(
          await issue(q, u, "verify", ip, scope),
          "Tunggu sebelum meminta kode lagi.",
          429,
        );
        if (next)
          check(
            await issue(q, { id: uid, email: next }, "verify", ip, "new-email"),
            "Tunggu sebelum meminta kode lagi.",
            429,
          );
        return true;
      }
      if (!(await consume(q, u, scope, body.code))) return false;
      if (
        next &&
        !(await consume(q, { id: uid, email: next }, "new-email", body.newCode))
      )
        return false;
      await requireFactor(false, uid, body.otp, q);
      if (remove) {
        const [active] = await q(
          "select 1 where exists(select 1 from emulator_instances where uid=$1 and ended is null) or exists(select 1 from vps_orders o join vps_instances i using(id) where o.uid=$1 and i.status not in ('deleted','destroyed')) or exists(select 1 from subscriptions where uid=$1 and expires>now()) or exists(select 1 from invoices where uid=$1 and status in ('CREATING','PENDING','UNKNOWN'))",
          [uid],
        );
        check(
          !active && Number(u.balance) === 0,
          "Hubungi bantuan: masih ada layanan, transaksi atau saldo.",
        );
        await q(
          "update users set name='Dihapus',email=$2,hash=null,google_sub=null,suspended=true,email_verified_at=null where id=$1",
          [uid, randomUUID() + "@deleted.invalid"],
        );
        await q("delete from factors where owner=$1", ["user:" + uid]);
        await q("delete from email_prefs where uid=$1", [uid]);
        await q("delete from email_queue where uid=$1", [uid]);
      } else
        await q(
          "update users set email=$2,google_sub=null,email_verified_at=now(),vps_verified=false where id=$1",
          [uid, next],
        );
      await q("delete from tokens where uid=$1", [uid]);
      await q("delete from email_codes where uid=$1", [uid]);
      return true;
    });
    check(ok, "Kode salah atau kedaluwarsa. Minta ulang kedua kode.");
    res.json({ ok: true });
  });
  admin.use("/email", (req, res, next) => {
    check(req.account.permissions.includes("*"));
    next();
  });
  admin.get("/email", async (req, res) => {
    const stored = await key();
    const hosts = [
      new URL(process.env.PUBLIC_URL).hostname,
      process.env.ADMIN_HOST,
      process.env.OLD_WEB,
      process.env.OLD_ADMIN,
      process.env.VNC_PUBLIC_HOST || process.env.MONITOR_VNC_HOST,
      process.env.MAIL_DOMAIN,
    ].filter(Boolean);
    const [dns, domains] = await Promise.all([
      dnsStatus(stored, process.env.MAIL_DOMAIN),
      Promise.all([...new Set(hosts)].map(monitor)),
    ]);
    res.json({
      configured: !!stored,
      dns,
      domains,
      vnc: process.env.VNC_PUBLIC_HOST || process.env.MONITOR_VNC_HOST,
      settings: (
        await query("select deadline,announcement from email_settings")
      )[0],
      events: await query(
        "select reason,count(*) from email_suppressions group by reason",
      ),
      logs: await query(
        "select uid,kind,status,created,email_id from email_queue where ($1::int is null or uid=$1) order by id desc limit 100",
        [
          req.query.uid
            ? z.coerce.number().int().positive().parse(req.query.uid)
            : null,
        ],
      ),
    });
  });
  admin.post("/email", async ({ body, ip }, res) => {
    if (body.key) {
      check(typeof body.key === "string");
      await validate(body.key, process.env.MAIL_DOMAIN);
      await saveKey(body.key);
    } else if (body.uid) {
      await tx(async (q) => {
        const [u] = await q(
          "select id,email from users where id=$1 and email_verified_at is null and not suspended for update",
          [body.uid],
        );
        check(u, "Akun tidak ditemukan atau sudah terverifikasi");
        check(
          await issue(q, u, "verify", ip),
          "Batas pengiriman kode tercapai.",
          429,
        );
      });
    } else if (body.deadline)
      await query("update email_settings set deadline=$1", [
        z.iso.datetime().parse(body.deadline),
      ]);
    else
      await tx(async (q) => {
        const text = z.string().trim().max(300).parse(body.announcement);
        await q("update email_settings set announcement=$1,announced=now()", [
          text,
        ]);
        if (text && body.send === true)
          await q(
            "insert into email_queue(uid,email,kind,detail,priority,dedup) select id,email,'announcement',$1,4,concat('announcement:',id,':',md5($1),':',current_date) from users where not suspended and email_verified_at is not null on conflict do nothing",
            [text],
          );
      });
    res.json({ ok: true });
  });
}
