import { fields, selection, insertInvoice } from "../gateways/index.js";
import { alias, label as cleanLabel } from "./public.js";
import { allowed, quote, usage, fxRate } from "./pricing.js";
import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { query, tx, check } from "../db.js";
import { move } from "../wallet.js";
import { provider, positive } from "./accounts.js";
import { seal } from "./crypto.js";
export const orderSchema = z.object({
  requestId: z.uuid(),
  plan: positive,
  price: positive,
  region: z.string().max(64),
  image: z.string().max(128),
  key: z
    .string()
    .regex(/^ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI[A-Za-z0-9+/]{43}$/)
    .optional(),
  terms: z.literal(true),
  payment: z.enum(["wallet", "qris"]),
  ...fields,
});
export const offers = `select p.id plan,p.name,p.price,p.unit,p.ram_mb,p.vcpu,s.disk_gb,s.slug,r.account,r.code region,r.name location,i.image,i.name os,m.cost,m.period,a.secret,a.provider,a.weight,a.max_instances,a.budget,a.auto_catalog,m.override_reason from vps_plans p join vps_plan_provider_map m on p.id=m.plan join provider_accounts a on a.id=m.account join vps_sizes s on s.account=a.id and s.slug=m.slug and s.ram_mb=p.ram_mb and s.vcpu=p.vcpu join vps_regions r on r.account=a.id join vps_images i on i.account=a.id and i.region=r.code where a.status='active' and a.synced>now()-interval '26 hours' and r.code=any(a.regions) and r.visible and r.available and i.available and i.visible and s.available and p.active and p.unit is not null`;
export const event = (q, id, text) =>
  q("insert into vps_events(order_id,event) values($1,$2)", [id, text]);
export const job = (q, kind, target) =>
  q("insert into jobs(kind,target) values($1,$2) on conflict do nothing", [
    kind,
    target,
  ]);
export async function paid(q, id, approved = false) {
  if (!approved) {
    // An unpaid checkout reserves no capacity. Serialize admission again when
    // money arrives; a paid order over quota needs review, never silent loss.
    const [online] = await q(
      "select account,uid,cost from vps_orders where id=$1 and status='pending' and source='qris'",
      [id],
    );
    if (online) {
      const [policy] = await q("select * from vps_policy for update");
      const [provider] = await q(
        "select max_instances,budget,status from provider_accounts where id=$1",
        [online.account],
      );
      const [owner] = await q(
        "select count(*)::int n from vps_orders where uid=$1 and status not in ('pending','deleted','refunded','cancelled')",
        [online.uid],
      );
      const used = await usage(q);
      const account = used.find((x) => x.account === online.account);
      if (
        policy.paused ||
        provider.status !== "active" ||
        owner.n >= policy.per_user ||
        (account?.n || 0) >= provider.max_instances ||
        (account?.spend || 0) + Number(online.cost) > Number(provider.budget) ||
        used.reduce((s, r) => s + r.spend, Number(online.cost)) >
          Number(policy.budget) ||
        used.reduce((s, r) => s + r.recent, 0) >= policy.hourly
      ) {
        await q("update vps_orders set status='review' where id=$1", [id]);
        return event(q, id, "Pembayaran diterima, menunggu tinjauan kuota");
      }
    }
    const review = await q(
      `update vps_orders o set status='review' from vps_plans p,vps_policy l where o.id=$1 and o.status='pending' and o.source<>'admin_grant' and p.id=o.plan and p.ram_mb>=16384 and l.review and not exists(select 1 from vps_orders prev join vps_plans pp on prev.plan=pp.id where prev.uid=o.uid and pp.ram_mb>=16384 and prev.status='active') returning o.id`,
      [id],
    );
    if (review.length) return event(q, id, "Menunggu tinjauan");
  }

  const [o] = await q(
    "update vps_orders set status='paid' where id=$1 and status in ('pending','review') returning *",
    [id],
  );
  check(o);
  await job(q, "create", id);
  await event(q, id, "Siap diproses");
}
export async function refund(q, id) {
  const [o] = await q(
    "update vps_orders set status='refunded' where id=$1 and status in ('paid','review','provisioning','failed','warranty') returning *",
    [id],
  );
  if (!o) return;
  if (o.price)
    await move(q, {
      uid: o.uid,
      vpsOrder: id,
      kind: "refund",
      delta: o.price,
      note: "Pengembalian VPS",
    });
  await event(q, id, "Aktivasi gagal");
  await q("insert into notifications(uid,message) values($1,$2)", [
    o.uid,
    o.price
      ? "Aktivasi VPS gagal. Dana dikembalikan ke saldo."
      : "Aktivasi VPS gratis gagal.",
  ]);
}
export async function checkout(uid, input, grant, make = provider) {
  const b = orderSchema.parse(input);
  if (b.region.startsWith("loc_")) {
    const pair = (
      await query("select distinct region,image from vps_images")
    ).find(
      (o) =>
        alias("loc", o.region) === b.region && alias("os", o.image) === b.image,
    );
    check(pair, "Pilihan tidak tersedia", 409);
    Object.assign(b, pair);
  }
  const m = b.payment === "qris" ? await selection(b, undefined, true) : null;
  return tx(async (q) => {
    const [policy] = await q("select * from vps_policy for update");
    const [user] = await q(
      "select vps_verified,suspended from users where id=$1 for update",
      [uid],
    );
    check(
      user && !user.suspended && user.vps_verified,
      "Verifikasi akun melalui bantuan terlebih dahulu",
    );
    const [prior] = await q("select * from vps_orders where id=$1", [
      b.requestId,
    ]);
    if (prior) {
      if (prior.invoice)
        check(
          (
            await q("select method from invoices where id=$1", [prior.invoice])
          )[0]?.method === b.method,
          "Metode pesanan berbeda",
          409,
        );
      check(
        prior.uid === uid &&
          prior.plan === b.plan &&
          (grant
            ? prior.aid === grant.aid && prior.days === grant.days
            : prior.price === b.price) &&
          prior.region === b.region &&
          prior.image === b.image &&
          prior.source === (grant ? "admin_grant" : b.payment) &&
          prior.login_key === (b.key || null),
        "ID transaksi telah digunakan",
        409,
      );
      return { id: prior.id, invoice: prior.invoice };
    }
    check(!policy.paused, "Penjualan VPS dijeda", 409);
    const [counts] = await q(
      `select count(*) filter(where uid=$1 and status not in ('pending','refunded','deleted','cancelled'))::int n,count(*) filter(where aid=$2 and created>=current_date)::int gratis from vps_orders`,
      [uid, grant?.aid],
    );
    check(counts.n < policy.per_user, "Batas VPS akun tercapai", 409);
    if (grant) {
      check(counts.gratis < policy.grants, "Batas gratis harian tercapai", 409);
      await q("insert into audit_logs(aid,action) values($1,$2)", [
        grant.aid,
        `VPS gratis ${b.requestId} untuk #${uid}: ${grant.reason}`,
      ]);
    }
    const choices = await q(
      offers +
        ` and p.id=$1 and p.price=$2 and r.code=$3 and i.image=$4 order by -ln(greatest(random(),0.000001))/a.weight`,
      [b.plan, b.price, b.region, b.image],
    );
    const fx = await fxRate(q),
      used = await usage(q);
    let selected;
    for (const a of choices) {
      if (!allowed(a, policy, fx, used)) continue;
      a.id = a.account;
      try {
        const p = make(a);
        const caps = await p.getCapacity(a.region);
        if (
          !(await p.listRegions()).some(
            (x) => x.code === a.region && x.available,
          )
        )
          continue;
        const [pending] = await q(
          `select count(*) n,coalesce(sum(p.ram_mb),0) ram,coalesce(sum(p.vcpu),0) cpu,coalesce(sum(s.disk_gb),0) disk from vps_orders o join vps_plans p on p.id=o.plan join vps_sizes s on s.account=o.account and o.slug=s.slug where o.account=$1 and o.status in ('paid','review','provisioning')`,
          [a.account],
        );
        if (
          caps.instance_count <= +pending.n ||
          caps.ram_mb < a.ram_mb + Number(pending.ram) ||
          caps.cpu_core < a.vcpu + Number(pending.cpu) ||
          caps.disk_gb < a.disk_gb + Number(pending.disk)
        )
          continue;
        selected = a;
        break;
      } catch (e) {
        if (!e.status) throw e;
      }
    }
    check(selected, "Stok habis atau kuota belum terkonfirmasi", 409);
    const a = selected,
      id = b.requestId,
      source = grant ? "admin_grant" : b.payment,
      invoice = source === "qris" ? randomUUID() : null,
      price = grant ? 0 : a.price;
    const days = grant ? grant.days : { day: 1, week: 7, month: 30 }[a.unit];
    if (invoice)
      await insertInvoice(
        q,
        invoice,
        uid,
        null,
        { price, name: "VPS " + cleanLabel(a.name, "Cloud"), order: id },
        "vps",
        m,
      );
    await q(
      `insert into vps_orders(id,uid,plan,account,region,image,slug,source,aid,reason,status,price,cost,days,login_key,invoice,terms_at) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'pending',$11,$12,$13,$14,$15,now())`,
      [
        id,
        uid,
        b.plan,
        a.account,
        a.region,
        a.image,
        a.slug,
        source,
        grant?.aid,
        grant?.reason,
        price,
        quote(a, fx, policy.margin).monthly,
        days,
        b.key,
        invoice,
      ],
    );
    const password = b.key
      ? null
      : seal(randomBytes(24).toString("base64url"), "server:" + id);
    await q(
      `insert into vps_instances(id,provider_account,region,tag,status,password,username) values($1,$2,$3,$4,'waiting',$5,'zeta')`,
      [id, a.account, a.region, "zeta-order-" + id, password],
    );
    if (source === "wallet")
      await move(q, {
        uid,
        vpsOrder: id,
        kind: "vps",
        delta: -price,
        note: cleanLabel(a.name, "VPS"),
      });
    if (!invoice) await paid(q, id);
    return { id, invoice, issue: !!invoice, price };
  });
}
export async function renew(uid, input) {
  const { id, requestId, price, unit } = z
    .object({
      id: z.uuid(),
      requestId: z.uuid(),
      price: positive,
      unit: z.enum(["day", "week", "month"]),
    })
    .parse(input);
  return tx(async (q) => {
    const [policy] = await q("select * from vps_policy for update");
    const [old] = await q("select * from wallet_entries where id=$1", [
      requestId,
    ]);
    if (old) {
      check(
        old.uid === uid &&
          old.kind === "renew" &&
          old.vps_order === id &&
          +old.amount === -price,
      );
      return { ok: true };
    }
    const [manual] = await q(
      "select o.price from vps_orders o join vps_instances i using(id) where o.id=$1 and o.uid=$2 and o.source='manual' and o.status='active' and i.status in ('active','stopped') and i.expires>now() for update",
      [id, uid],
    );
    if (manual) {
      check(price === manual.price && unit === "month" && !policy.paused);
      await move(q, {
        uid,
        requestId,
        vpsOrder: id,
        kind: "renew",
        delta: -price,
        note: "Perpanjangan VPS",
      });
      await q(
        "update vps_instances set expires=expires+interval '720 hours' where id=$1",
        [id],
      );
      await event(q, id, "Perpanjangan manual dari saldo");
      return { ok: true };
    }
    const [a] = await q(
      `select p.price,p.unit,m.cost,m.period,m.override_reason,p.name,a.auto_catalog from vps_orders o join vps_instances i using(id) join vps_plans p on p.id=o.plan join vps_plan_provider_map m on m.plan=p.id and m.account=o.account and m.slug=o.slug join provider_accounts a on a.id=o.account join users u on u.id=o.uid where o.id=$1 and o.uid=$2 and not u.suspended and p.active and a.status='active' and o.status='active' and i.status in ('active','stopped') and i.expires>now() and i.ready<now()-interval '10 minutes' and not exists(select from jobs where target=o.id::text and kind='delete') for update of i,o`,
      [id, uid],
    );
    check(
      a && !policy.paused && a.price === price && a.unit === unit,
      "Perpanjangan tidak tersedia atau harga berubah",
      409,
    );
    const fx = await fxRate(q);
    check(
      a.auto_catalog ||
        (fx && (quote(a, fx, policy.margin).ok || a.override_reason)),
      "Harga sedang ditinjau",
      409,
    );
    await move(q, {
      uid,
      requestId,
      vpsOrder: id,
      kind: "renew",
      delta: -price,
      note: cleanLabel(a.name, "VPS"),
    });
    await q(
      "update vps_instances set expires=expires+make_interval(days=>$2) where id=$1",
      [id, { day: 1, week: 7, month: 30 }[unit]],
    );
    await event(q, id, "Diperpanjang dari saldo");
    return { ok: true };
  });
}
