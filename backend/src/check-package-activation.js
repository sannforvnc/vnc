import { pool, tx } from "./db.js";
import { quota } from "./runtime.js";

try {
  const [arg, ...extra] = process.argv.slice(2);
  if (
    !/^[1-9][0-9]{0,9}$/.test(arg ?? "") ||
    Number(arg) > 2147483647 ||
    extra.length
  )
    throw new Error("Penggunaan: npm run check:activation -- ID_PELANGGAN");
  const uid = Number(arg);
  const report = await tx(async (q) => {
    await q("set transaction isolation level repeatable read read only");
    const [account] = await q(
      `select u.id,u.suspended,u.balance::text,s.name as base_plan,s.expires as base_expires
       from users u left join current_rental s on s.uid=u.id where u.id=$1`,
      [uid],
    );
    if (!account) throw new Error("ID pelanggan tidak ditemukan");
    const [entitlement] = await q(quota, [uid]);
    const addons = await q(
      "select id,slots,expires,expires>now() as unexpired from subscription_sessions where uid=$1 order by expires desc",
      [uid],
    );
    const [sessions] = await q(
      "select count(*)::int as used from emulator_instances where uid=$1 and ended is null and created_by_admin is null",
      [uid],
    );
    const wallet = await q(
      `select id,kind,pid,invoice,amount::text,balance_after::text,created from wallet_entries
       where uid=$1 and kind in ('purchase','topup') order by created desc,id desc limit 50`,
      [uid],
    );
    const invoices = await q(
      `select i.id,i.kind,i.status,i.plan->>'name' as name,i.plan->'addon' as addon,
       p.paid,w.id as topup_entry from invoices i
       left join payments p on p.invoice=i.id
       left join wallet_entries w on w.invoice=i.id and w.kind='topup' and w.uid=i.uid
       where i.uid=$1 and i.kind in ('package','topup') order by i.created desc,i.id desc limit 50`,
      [uid],
    );
    return {
      account,
      quota: entitlement?.quota ?? 0,
      used: sessions.used,
      available: Math.max(0, (entitlement?.quota ?? 0) - sessions.used),
      addons,
      wallet,
      invoices,
      checks: {
        suspended: Boolean(account.suspended),
        addon_without_active_base:
          !account.suspended && !entitlement && addons.some((a) => a.unexpired),
        quota_full: Boolean(entitlement && sessions.used >= entitlement.quota),
        paid_without_payment_record: invoices
          .filter((i) => i.status === "PAID" && !i.paid)
          .map((i) => i.id),
        paid_topup_without_wallet_entry: invoices
          .filter(
            (i) => i.kind === "topup" && i.status === "PAID" && !i.topup_entry,
          )
          .map((i) => i.id),
      },
    };
  });
  console.log(JSON.stringify(report, null, 2));
} catch (err) {
  console.error(
    err.code ? `Pemeriksaan database gagal (${err.code}).` : err.message,
  );
  process.exitCode = 1;
} finally {
  await pool.end();
}
