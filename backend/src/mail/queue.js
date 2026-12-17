import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { query, tx, check } from "../db.js";
import { render, prefs } from "./templates/index.js";
import { key, send } from "./provider.js";

function mac(s) {
  const pepper = process.env.EMAIL_PEPPER || process.env.VPS_SECRET_KEY;
  check(pepper?.length >= 32, "EMAIL_PEPPER belum tersedia", 503);
  return createHmac("sha256", pepper).update(s).digest("hex");
}
// Only the opaque challenge ID and keyed digest are persisted. Recreate at send time.
function digits(id) {
  return String(parseInt(mac("otp:" + id).slice(0, 12), 16) % 1000000).padStart(
    6,
    "0",
  );
}
export async function enqueue(q, user, kind, codeId = null) {
  await q(
    "insert into email_queue(uid,email,kind,code_id,priority) values($1,$2,$3,$4,$5)",
    [user.id, user.email, kind, codeId, codeId ? 0 : 1],
  );
}
export async function issue(q, user, purpose, ip, scope = purpose) {
  const { email, id: uid } = user;
  await q("select pg_advisory_xact_lock(325,hashtext($1))", [email]);
  const [limit] = await q(
    "select count(*)>=5 or max(created)>now()-interval '60 seconds' blocked from email_codes where email=$1 and created>now()-interval '1 hour'",
    [email],
  );
  if (limit.blocked) return false;
  const id = randomUUID();
  await q(
    "update email_codes set used_at=now() where uid=$1 and scope=$2 and used_at is null",
    [uid, scope],
  );
  await q(
    "insert into email_codes(id,uid,email,purpose,scope,code_hash,expires,ip_hash) values($1,$2,$3,$4,$5,$6,now()+interval '10 min',$7)",
    [
      id,
      uid,
      email,
      purpose,
      scope,
      mac(id + ":" + digits(id)),
      mac("ip:" + ip),
    ],
  );
  await enqueue(q, user, purpose, id);
  return true;
}
export async function consume(q, user, scope, input, link) {
  const [row] = await q(
    "select * from email_codes where uid=$1 and email=$2 and scope=$3 and used_at is null and attempts<5 and case when $4 then created+interval '30 min'>now() else expires>now() end order by created desc limit 1 for update",
    [user.id, user.email, scope, !!link],
  );
  if (!row) return false;
  const expected = link ? mac("reset:" + row.id) : row.code_hash;
  const received = link ? String(link) : mac(row.id + ":" + input);
  const ok =
    /^[0-9a-f]{64}$/.test(received) &&
    timingSafeEqual(Buffer.from(expected), Buffer.from(received));
  await q(
    "update email_codes set attempts=attempts+1,used_at=case when $2 then now() end where id=$1",
    [row.id, ok],
  );
  return ok;
}
export async function schedule() {
  await query(
    "update email_queue set status='skipped' where status='pending' and priority>=3 and created<now()-interval '1 day'",
  );
  await query(`with dates as (select uid,expires,(expires at time zone 'Asia/Jakarta')::date-(now() at time zone 'Asia/Jakarta')::date as days from subscriptions)
 insert into email_queue(uid,email,kind,detail,dedup,priority)
 select u.id,u.email,'reminder',d.expires::text,concat(u.id,':',extract(epoch from d.expires),':',days),3
 from dates d join users u on d.uid=u.id
 where days in (7,3,1,0,-1) and not suspended and email_verified_at is not null on conflict do nothing`);
  await query("delete from mail_usage where attempt<now()-interval '32 days'");
  await query("delete from email_codes where created<now()-interval '2 days'");
}
async function claim(q) {
  const [lock] = await q("select pg_try_advisory_xact_lock(8124) ok");
  if (!lock.ok) return;
  const [job] =
    await q(`select j.*,u.name,p.lang,p.reminders,p.receipts,p.announcements,p.servers,
 (u.suspended or (j.email<>u.email and c.scope is distinct from 'new-email')
 or (s.email is not null and (s.reason<>'unsubscribe' or j.priority>=2 or j.kind in ('receipt','vps')))
 or (j.code_id is not null and (c.used_at is not null or c.expires<=now() or c.attempts>=5))
 or (j.kind='reminder' and not exists(select 1 from subscriptions where uid=j.uid and expires=case when j.kind='reminder' then j.detail::timestamptz end))
 ) skip
 from email_queue j join users u on u.id=j.uid left join email_prefs p on p.uid=j.uid
 left join email_suppressions s on s.email=j.email left join email_codes c on c.id=j.code_id
 where j.status='pending' and j.due<=now() order by j.priority,j.id limit 1 for update of j skip locked`);
  if (!job) return;
  if (job.skip || job[prefs[job.kind]] === false) {
    await q("update email_queue set status='skipped' where id=$1", [job.id]);
    return;
  }
  const [usage] = await q(
    "select count(*) filter(where attempt>=date_trunc('day',now(),'UTC')) today,count(*) monthly from mail_usage where attempt>=date_trunc('month',now(),'UTC')",
  );
  const share = prefs[job.kind] ? 0.8 : 1;
  if (!(
    usage.today < share * Number(process.env.MAIL_DAILY_LIMIT || 200) &&
    usage.monthly < share * Number(process.env.MAIL_MONTHLY_LIMIT || 1000)
  ))
    return;
  await q("insert into mail_usage default values");
  await q(
    "update email_queue set tries=tries+1,due=now()+interval '3 min' where id=$1",
    [job.id],
  );
  return job;
}
export async function deliver() {
  const apiKey = await key();
  if (!apiKey) return;
  const job = await tx(claim);
  if (!job) return;
  if (job.code_id) {
    job.code = digits(job.code_id);
    if (job.kind === "reset")
      job.link =
        process.env.PUBLIC_URL +
        "/login#reset=" +
        mac("reset:" + job.code_id) +
        "&email=" +
        encodeURIComponent(job.email);
  }
  let receipt;
  try {
    receipt = await send(apiKey, render(job));
  } catch (e) {
    const delay = e.limited ? Math.max(60, e.delay) : 15 * 2 ** job.tries;
    await query(
      "update email_queue set status=$2,due=now()+make_interval(secs=>$3) where id=$1",
      [job.id, e.permanent || job.tries >= 5 ? "failed" : "pending", delay],
    );
    if (e.limited)
      await query(
        "update email_queue set due=greatest(due,now()+make_interval(secs=>$1)) where status='pending'",
        [delay],
      );
    return;
  }
  await query(
    "update email_queue set status='sent',sent_at=now(),email_id=$2 where id=$1",
    [job.id, receipt],
  );
}
export function startMail() {
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      await deliver();
    } catch {
      console.warn("Antrean email tidak tersedia");
    } finally {
      busy = false;
    }
  };
  const reminders = () =>
    schedule().catch(() => console.warn("Pengingat tidak tersedia"));
  reminders();
  setInterval(reminders, 3600000);
  setInterval(tick, 2000);
}
