import { query, tx, check } from "./db.js";
import { peerKey } from "./external-vnc.js";
export const peerPredicate = `(not u.vnc_ip_lock or exists(select 1 from user_vnc_ips p join session_vnc_ips j on j.ip_id=p.id where p.uid=u.id and j.instance=i.id and p.ip=$3::inet and least(p.expires,j.expires)>now()))`;
export async function ipStatus(uid, id, address) {
  const key = peerKey(address);
  const allowedIps = await query(
    `select p.id,p.ip::text ip,least(p.expires,j.expires) expires,p.ip=$3::inet as current from user_vnc_ips p join session_vnc_ips j on j.ip_id=p.id where p.uid=$1 and j.instance=$2 and least(p.expires,j.expires)>now() order by p.added desc`,
    [uid, id, key],
  );
  const [{ vnc_ip_lock }] = await query(
    "select vnc_ip_lock from users where id=$1",
    [uid],
  );
  const match = allowedIps.find((i) => i.current);
  return {
    yourIp: address.replace(/^::ffff:(?=\d+\.)/i, ""),
    ipAllowed: !vnc_ip_lock || !!match,
    locked: vnc_ip_lock,
    allowedIps,
    expires: match?.expires ?? null,
  };
}
export async function allowIp(uid, id, address) {
  return tx(async (q) => {
    await q("select id from users where id=$1 and not suspended for update", [
      uid,
    ]);
    check(
      (
        await q(
          "select id from emulator_instances where uid=$1 and id=$2 and state='Online' and ended is null for update",
          [uid, id],
        )
      ).length,
    );
    const [p] = await q(
      `insert into user_vnc_ips(uid,ip,expires) values($1,$2,now()+interval '12 hours') on conflict(uid,ip) do update set added=now(),expires=excluded.expires returning id,expires`,
      [uid, peerKey(address)],
    );
    await q(
      "insert into session_vnc_ips values($1,$2,$3) on conflict(ip_id,instance) do update set expires=excluded.expires",
      [p.id, id, p.expires],
    );
    return q(
      "delete from user_vnc_ips where id in(select id from user_vnc_ips where uid=$1 order by added desc,id desc offset 3) returning ip::text ip",
      [uid],
    );
  });
}
