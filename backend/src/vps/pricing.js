import { z } from "zod";
import { check, query, tx } from "../db.js";
import { positive, label } from "./accounts.js";
const unit = z.enum(["day", "week", "month"]);
export function quote(plan, fx, margin) {
  const days = { day: 1, week: 7, month: 30 }[plan.unit];
  const perHour = Number(plan.cost) / (plan.period === "hour" ? 1 : 730);
  const cost = Math.ceil(perHour * 24 * days * Number(fx?.rate));
  const minimum = Math.ceil((cost * (100 + margin)) / 100);
  return {
    cost,
    minimum,
    profit: plan.price - cost,
    ok: !!fx && cost > 0 && plan.price >= minimum,
    monthly: Math.ceil(perHour * 744 * 10000) / 10000,
  };
}
export const fxRate = async (q) =>
  (await q("select * from fx_rates order by id desc limit 1"))[0];
export async function usage(q) {
  return q(
    `select account, count(*) filter(where status not in ('deleted','refunded','cancelled'))::int n, sum(cost)::float spend,count(*) filter(where created>now()-interval '1 hour')::int recent from vps_orders where status not in ('cancelled','pending') and (created>=date_trunc('month',now()) or created>=now()-interval '1 hour' or status not in ('deleted','refunded')) group by account`,
  );
}
export function allowed(a, policy, fx, used) {
  const price = quote(a, fx, policy.margin),
    row = used.find((x) => x.account === a.account);
  return (
    !policy.paused &&
    (a.auto_catalog || (fx && (price.ok || a.override_reason))) &&
    price.monthly + (row?.spend || 0) <= +a.budget &&
    price.monthly + used.reduce((n, s) => n + s.spend, 0) <= +policy.budget &&
    (row?.n || 0) < a.max_instances &&
    used.reduce((n, s) => n + s.recent, 0) < policy.hourly
  );
}
export function pricing(admin) {
  admin.get("/cloud/catalog", async (req, res) => {
    const [policy] = await query("select * from vps_policy"),
      fx = await fxRate(query),
      maps = await query(
        "select m.*,p.name,p.price,p.unit from vps_plan_provider_map m join vps_plans p on m.plan=p.id",
      );
    res.json({
      policy,
      fx,
      usage: await usage(query),
      plans: await query("select * from vps_plans order by id"),
      sizes: await query("select * from vps_sizes where available"),
      maps: maps.map((m) => ({ ...m, quote: quote(m, fx, policy.margin) })),
      regions: await query("select * from vps_regions order by position"),
      images: await query("select * from vps_images order by position"),
    });
  });
  admin.post("/cloud/policy", async ({ body }, res) => {
    const b = z
      .object({
        margin: z.coerce.number().int().min(0).max(500),
        budget: positive,
        hourly: positive,
        per_user: positive,
        grants: positive,
        paused: z.boolean(),
        review: z.boolean(),
      })
      .parse(body);
    await query(
      "update vps_policy set paused=$1,margin=$2,budget=$3,hourly=$4,per_user=$5,review=$6,grants=$7",
      [b.paused, b.margin, b.budget, b.hourly, b.per_user, b.review, b.grants],
    );
    res.json({ ok: true });
  });
  admin.post("/cloud/pause", async (req, res) => {
    await query("update vps_policy set paused=true");
    res.json({ ok: true });
  });
  admin.post("/cloud/fx", async ({ body }, res) => {
    await query("insert into fx_rates(rate,source) values($1,$2)", [
      positive.parse(body.rate),
      label.parse(body.source),
    ]);
    res.json({ ok: true });
  });
  admin.post("/cloud/plan", async ({ body, uid }, res) => {
    const b = z
      .object({
        id: positive,
        account: positive,
        slug: label,
        name: label.optional(),
        price: positive,
        unit,
        cost: z.coerce.number().positive(),
        period: z.enum(["hour", "month"]),
        active: z.boolean(),
        reason: z.string().trim().max(200),
      })
      .parse(body);
    await tx(async (q) => {
      const [policy] = await q("select * from vps_policy for update"),
        fx = await fxRate(q);
      const [s] = await q(
        "select s.disk_gb,a.auto_catalog from vps_sizes s join vps_plans p on p.ram_mb=s.ram_mb and p.vcpu=s.vcpu join provider_accounts a on a.id=s.account where s.available and p.id=$1 and s.account=$2 and s.slug=$3",
        [b.id, b.account, b.slug],
      );
      check(s, "Spesifikasi tidak cocok", 400);
      const price = quote(b, fx, policy.margin);
      const override = b.active && !price.ok;
      check(
        !override || (fx && b.reason.length >= 10),
        "Harga di bawah margin minimum atau kurs belum ada",
        409,
      );
      if (override)
        await q("insert into audit_logs(aid,action) values($1,$2)", [
          uid,
          `Override margin VPS ${b.id}: ${b.reason}`,
        ]);
      await q(
        "update vps_plans set price=$2,unit=$3,active=$4,disk_gb=$5,name=coalesce($6,name) where id=$1",
        [b.id, b.price, b.unit, b.active, s.disk_gb, b.name],
      );
      await q(
        "update vps_plan_provider_map set override_reason=null where plan=$1",
        [b.id],
      );
      await q(
        "insert into vps_plan_provider_map values($1,$2,$3,$4,$5,$6) on conflict(plan,account) do update set slug=$3,cost=$4,period=$5,override_reason=$6",
        [b.id, b.account, b.slug, b.cost, b.period, override ? b.reason : null],
      );
    });
    res.json({ ok: true });
  });
  admin.post("/cloud/publish", async ({ body }, res) => {
    const b = z
      .object({
        account: positive,
        region: label,
        image: label.optional(),
        visible: z.boolean(),
        name: label,
        position: z.coerce.number().int().min(0).max(999),
      })
      .parse(body);
    await query(
      b.image
        ? "update vps_images set visible=$1,name=$2,position=$3 where account=$4 and region=$5 and image=$6"
        : "update vps_regions set visible=$1,name=$2,position=$3 where account=$4 and code=$5",
      [
        b.visible,
        b.name,
        b.position,
        b.account,
        b.region,
        ...(b.image ? [b.image] : []),
      ],
    );
    res.json({ ok: true });
  });
}
