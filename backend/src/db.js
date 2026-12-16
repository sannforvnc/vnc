import { userInfo } from "node:os";
import pg from "pg";
export const pool = new pg.Pool(
  process.env.DATABASE_URL
    ? { connectionString: process.env.DATABASE_URL }
    : {
        user: userInfo().username,
        host: "/var/run/postgresql",
        database: "zetavnc",
      },
);
export const query = async (sql, params = [], client = pool) =>
  (await client.query(sql, params)).rows;
export async function tx(fn) {
  const c = await pool.connect();
  try {
    await c.query("begin");
    const result = await fn((s, p) => query(s, p, c));
    await c.query("commit");
    return result;
  } catch (e) {
    await c.query("rollback");
    throw e;
  } finally {
    c.release();
  }
}
export function check(ok, message = "Akses ditolak", status = 403) {
  if (!ok) throw Object.assign(new Error(message), { status });
}
// Validate before collecting payment. A QRIS invoice already issued must still
// settle if the main subscription expires while payment is being confirmed.
export async function checkPackageEligibility(q, uid, plan) {
  if (!plan.addon) return;
  const [base] = await q(
    "select uid from subscriptions where uid=$1 and expires>statement_timestamp() and slots>0",
    [uid],
  );
  check(base, "Aktifkan paket utama sebelum membeli sesi tambahan.", 409);
}
export async function grant(q, uid, plan, date) {
  if (plan.addon)
    await q(
      `insert into subscription_sessions(uid,expires,slots) values($1,$2::timestamptz+make_interval(days=>$3),$4)`,
      [uid, date, plan.days, plan.slots],
    );
  else
    await q(
      `insert into subscriptions(uid,expires,slots,name,afk_slots) values($1,$2::timestamptz+make_interval(days=>$3),$4,$5,$6) on conflict(uid) do update set expires=greatest(subscriptions.expires,$2::timestamptz)+make_interval(days=>$3),slots=$4,name=$5,afk_slots=$6`,
      [uid, date, plan.days, plan.slots, plan.name, plan.afk_slots ?? 1],
    );
  await q("insert into notifications(uid,message) values($1,$2)", [
    uid,
    `Paket ${plan.name} aktif selama ${plan.days} hari.`,
  ]);
}
