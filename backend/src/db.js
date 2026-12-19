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
export async function grant(q, uid, plan, date) {
  // Only pre-migration QRIS invoice snapshots still carry add-on terms.
  if (plan.addon)
    await q(
      `insert into subscription_sessions(uid,expires,slots) values($1,$2::timestamptz+$3::int*interval '24 hours',$4)`,
      [uid, date, plan.days, plan.slots],
    );
  else {
    // Lock the parent even on the first purchase (no subscription row yet).
    await q("select id from users where id=$1 for update", [uid]);
    await q(
      `insert into rental_periods(uid,starts,ends,slots,name,afk_slots)
      select uid,'-infinity',expires,slots,name,afk_slots from subscriptions s
      where uid=$1 and expires>$2 and not exists(select 1 from rental_periods where uid=s.uid and ends=s.expires)
      on conflict do nothing`,
      [uid, date],
    );
    await q(
      `with renewed as (insert into subscriptions(uid,expires,slots,name,afk_slots) values($1,$2::timestamptz+$3::int*interval '24 hours',$4,$5,$6) on conflict(uid) do update set expires=greatest(subscriptions.expires,$2::timestamptz)+$3::int*interval '24 hours',slots=$4,name=$5,afk_slots=$6 returning *)
      insert into rental_periods(uid,starts,ends,slots,name,afk_slots)
      select uid,expires-$3::int*interval '24 hours',expires,slots,name,afk_slots from renewed`,
      [uid, date, plan.days, plan.slots, plan.name, plan.afk_slots ?? 1],
    );
  }
  await q("insert into notifications(uid,message) values($1,$2)", [
    uid,
    plan.addon
      ? `Slot tambahan ${plan.name} tercatat sesuai ketentuan invoice lama.`
      : `Paket ${plan.name}: ${plan.days} hari ditambahkan, ${plan.slots} slot selama periode tersebut.`,
  ]);
}
