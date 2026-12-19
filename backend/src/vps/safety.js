import { internal } from "./public.js";
import { z } from "zod";
import { tx, check, query } from "../db.js";
import { checkout, event, paid, refund, job } from "./orders.js";
import { positive, label } from "./accounts.js";
export function safety(admin, customer) {
  admin.get("/cloud/ops", async (req, res) =>
    res.json({
      orders: await query(
        `select (select json_agg(json_build_object('plan',p.id,'name',p.name,'price',p.price,'unit',p.unit)) from vps_plan_provider_map m join vps_plans p on p.id=m.plan join vps_sizes s on s.account=m.account and s.slug=m.slug join vps_sizes old on old.account=m.account and old.slug=o.slug where m.account=o.account and p.active and s.available and s.ram_mb>old.ram_mb and s.vcpu>=old.vcpu and s.disk_gb>=old.disk_gb) upgrades,o.id,concat('vps-',left(replace(o.id::text,'-',''),12)) hostname,o.source,o.status,o.uid,o.price,o.region,o.reason,o.created,i.status state,i.recovery,exists(select from jobs where target=o.id::text and kind<>'warranty') busy,i.ssh_checked,i.ssh_reachable,host(i.ip) ip from vps_orders o join vps_instances i using(id) order by created desc limit 200`,
      ),
      orphans: await query(
        "select * from vps_orphans order by seen desc limit 100",
      ),
      reports: await query(
        "select * from vps_abuse_reports order by created desc limit 100",
      ),
      users: await query(
        "select id,email,vps_verified from users where not suspended order by id",
      ),
    }),
  );
  admin.post("/cloud/verify", async ({ body, uid }, res) => {
    const id = positive.parse(body.id);
    await tx(async (q) => {
      await q("update users set vps_verified=$2 where id=$1", [
        id,
        z.boolean().parse(body.verified),
      ]);
      await q("insert into audit_logs(aid,action) values($1,$2)", [
        uid,
        `Verifikasi kontak VPS #${id}: ${label.parse(body.reason)}`,
      ]);
    });
    res.json({ ok: true });
  });
  admin.post("/cloud/grant", async ({ body, uid }, res) =>
    res.json(
      await checkout(
        positive.parse(body.uid),
        { ...body, terms: true, payment: "wallet" },
        {
          aid: uid,
          reason: label.parse(body.reason),
          days: body.days === null ? null : positive.max(365).parse(body.days),
        },
      ),
    ),
  );
  admin.post("/cloud/review", async ({ body }, res) => {
    await tx(async (q) => {
      const id = z.uuid().parse(body.id);
      check(
        (
          await q(
            "select id from vps_orders where id=$1 and status='review' for update",
            [id],
          )
        ).length,
      );
      if (z.boolean().parse(body.approve)) await paid(q, id, true);
      else await refund(q, id);
    });
    res.json({ ok: true });
  });
  customer.post("/vps/report", async ({ body, uid }, res) => {
    body.id = internal(body.id);
    const id = z.uuid().parse(body.id);
    await tx(async (q) => {
      const [o] = await q(
        `select i.ready>now()-interval '10 minutes' covered from vps_instances i join vps_orders o using(id) where i.id=$1 and o.uid=$2 and o.source<>'manual' and o.status='active' and i.status='active' for update`,
        [id, uid],
      );
      check(o);
      check(
        !(
          await q(
            "select id from vps_abuse_reports where order_id=$1 and status='open'",
            [id],
          )
        ).length,
        "Laporan masih diproses",
        409,
      );
      await q("insert into vps_abuse_reports(order_id,report) values($1,$2)", [
        id,
        o.covered ? "Gangguan aktivasi" : "Bantuan login",
      ]);
      if (o.covered)
        await q(
          "insert into jobs(kind,target) values('warranty',$1) on conflict(kind,target) do update set due=now() where jobs.due<now()+interval '2 minutes'",
          [id],
        );
    });
    res.json({ ok: true });
  });
  admin.post("/cloud/resolve", async ({ body }, res) => {
    await tx(async (q) => {
      const [r] = await q(
        "update vps_abuse_reports set status='resolved' where id=$1 and status='open' returning order_id",
        [positive.parse(body.id)],
      );
      check(r);
      await q(
        "insert into notifications(uid,message) select uid,$2 from vps_orders where id=$1",
        [r.order_id, label.parse(body.message)],
      );
    });
    res.json({ ok: true });
  });
}
