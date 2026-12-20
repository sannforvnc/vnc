import { label, planLabel, publicOffer } from "./vps/public.js";
import { available, canStart } from "./capacity.js";
import { vitals } from "./vitals.js";
import { query, check } from "./db.js";
import { regionHealth } from "./regions.js";
import { offers } from "./vps/orders.js";
import { fxRate, usage, allowed } from "./vps/pricing.js";
const number = (n) => (Number.isFinite(n) && n >= 0 ? n : null);
const display = (s) => (/^[\p{L}][\p{L} 0-9_-]{0,60}$/u.test(s) ? s : "Region");
import { verifyEgress } from "./egress.js";
let probe,
  expires = 0;
export async function regions(placement = false) {
  const network = placement && process.env.GAME_NETWORK === "restricted";
  if (network && Date.now() >= expires) {
    expires = Date.now() + 15000;
    probe = verifyEgress().catch(() => false);
  }
  const local = network && (await probe);
  const rows = await query(
    `with nodes as (select '' id,'Server utama' name,$1::int max_instances union all select id::text,name,max_instances from emulator_regions where not draining) select *, (select count(*)::int from emulator_instances e where ended is null and coalesce(e.region_id::text,'')=nodes.id) used, (select round(avg(online::int)*100,2)::float from region_samples where region=nodes.id and minute>now()-interval '30 days') uptime from nodes`,
    [Number(process.env.MAX_INSTANCES || 5)],
  );
  return rows
    .map(({ id, name, max_instances: max, used, uptime }) => {
      const h = id
        ? regionHealth(id)
        : { ...vitals(), free: available(), lag: 0 };
      const status = !h
        ? "Perawatan"
        : !canStart(h, used, max)
          ? "Penuh"
          : "Online";
      const { cpu, load, ram, free, disk, diskFree, lag } = h || {};
      return {
        id,
        name: display(name),
        ...(placement && {
          gameNetwork: id ? network && !!h?.restricted : local,
        }),
        max,
        used,
        uptime,
        status,
        cpu: number(cpu),
        load: number(load),
        ram: number(ram),
        ramUsed: number(ram - free),
        disk: number(disk),
        diskUsed: number(disk - diskFree),
        lag: number(lag),
        score:
          status === "Online"
            ? 50 * (1 - used / max) +
              20 / (1 + (load / cpu || 0)) +
              15 / (1 + (lag ?? 100) / 100) +
              0.15 * (uptime ?? 50)
            : -1,
      };
    })
    .sort((a, b) => b.score - a.score);
}
export function publicRegion({ id, name, status, gameNetwork }) {
  return {
    id,
    name: planLabel(name, "Region"),
    status,
    ...(gameNetwork === undefined ? {} : { gameNetwork }),
  };
}
export async function sample() {
  for (const r of await regions()) {
    await query(
      "insert into region_samples values($1,date_trunc('minute',now()),$2) on conflict do nothing",
      [r.id, r.status !== "Perawatan"],
    );
    if (r.status === "Online")
      await query(
        "with waiting as (delete from region_waitlist where region=$1 returning uid) insert into notifications(uid,message) select uid,$2 from waiting",
        [r.id, `Slot ${r.name} tersedia kembali.`],
      );
  }
  await query(
    "delete from region_samples where minute<now()-interval '30 days'",
  );
}
export function catalog(api) {
  let cache,
    until = 0;
  api.get("/ping", (req, res) => res.json({ ok: true }));
  api.get("/status", async (req, res) => {
    if (Date.now() > until) {
      cache = {
        regions: (await regions()).map(publicRegion),
        updates: await query(
          "select message,created from service_updates order by id desc limit 10",
        ),
        cloud: (
          await query(
            `select distinct name,available from vps_regions r join provider_accounts a on a.id=r.account where visible and a.status='active'`,
          )
        ).map((r) => ({ ...r, name: label(display(r.name), "Lokasi cloud") })),
      };
      until = Date.now() + 10000;
    }
    res.json(cache);
  });
  api.get("/catalog", async (req, res) => {
    const [policy] = await query("select * from vps_policy"),
      fx = await fxRate(query),
      used = await usage(query);
    const options = (
      await query(
        offers +
          ` and a.provider='civo' and (a.quota->>'instance_count')::int>0 order by r.position,i.position`,
      )
    )
      .filter((a) => allowed(a, policy, fx, used))
      .map(publicOffer);
    res.json({
      plans: (
        await query(
          "select id,name,price,unit from vps_plans where active order by ram_mb",
        )
      ).map((p) => ({ ...p, name: planLabel(p.name, "Paket VPS " + p.id) })),
      options,
      pendingSizes: (
        await query(
          `select distinct s.ram_mb,s.vcpu,s.disk_gb from vps_sizes s join provider_accounts a on a.id=s.account where s.available and a.auto_catalog and a.status='active' and a.synced>now()-interval '26 hours' and (a.quota->>'instance_count')::int>0 and exists(select 1 from vps_regions r join vps_images i on i.account=r.account and i.region=r.code where r.account=a.id and r.visible and r.available and i.available and i.visible) and not exists(select 1 from vps_plan_provider_map m join vps_plans p on p.id=m.plan where m.account=s.account and m.slug=s.slug and p.active and p.unit is not null) order by s.ram_mb,s.vcpu,s.disk_gb`,
        )
      ).map(() => ({})),
    });
  });
}
export async function waitlist({ uid, body }, res) {
  check(
    (await regions()).some(
      (r) => r.id === body.region && r.status !== "Online",
    ),
  );
  await query(
    "insert into region_waitlist values($1,$2) on conflict do nothing",
    [uid, body.region],
  );
  res.json({ ok: true });
}
