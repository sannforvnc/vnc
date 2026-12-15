import { names, other } from "./providers/other.js";
import argon2 from "argon2";
import { z } from "zod";
import { check, query, tx } from "../db.js";
import { seal, unseal } from "./crypto.js";
import { civo } from "./providers/civo.js";
export function provider(a) {
  if (a.provider !== "civo")
    return other(a, unseal(a.secret, "provider:" + a.id));
  return civo(a.id, unseal(a.secret, "provider:" + a.id));
}
export const positive = z.coerce.number().int().positive().max(1000000000),
  label = z.string().trim().min(1).max(80);
export async function fetchCatalog(a, p) {
  const { regions, quota } = await p.validateCredentials(),
    sizes = await p.listSizes();
  for (const r of regions) {
    if ((!a.auto_catalog && !a.regions.includes(r.code)) || !r.available)
      continue;
    r.network = await p.network(r.code);
    r.images = r.network ? await p.listImages(r.code) : [];
  }
  return { regions, quota, sizes };
}
async function storeCatalog(q, a, data) {
  const { regions, quota, sizes } = data;
  const codes = a.auto_catalog
    ? regions.filter((r) => r.available && r.network).map((r) => r.code)
    : a.regions;
  const rows = await q(
    "update provider_accounts set quota=$2,synced=now(),regions=$4 where id=$1 and secret=$3 returning id",
    [a.id, quota, a.secret, codes],
  );
  check(rows.length, "Pengaturan provider berubah saat sinkronisasi", 409);
  for (const table of ["vps_regions", "vps_sizes", "vps_images"])
    await q(`update ${table} set available=false where account=$1`, [a.id]);
  for (const s of sizes)
    await q(
      "insert into vps_sizes values($1,$2,$3,$4,$5,true) on conflict(account,slug) do update set ram_mb=$3,vcpu=$4,disk_gb=$5,available=true",
      [a.id, s.slug, s.ram, s.cpu, s.disk],
    );
  for (const r of regions) {
    await q(
      "insert into vps_regions(account,code,name,country,network,available,visible) values($1,$2,$3,$4,$5,$6,$7) on conflict(account,code) do update set network=$5,available=$6,visible=case when $7 then true else vps_regions.visible end",
      [
        a.id,
        r.code,
        r.name,
        r.country,
        r.network,
        !!r.network && r.available,
        !!a.auto_catalog,
      ],
    );
    for (const i of r.images || [])
      await q(
        "insert into vps_images(account,region,image,name,available,visible) values($1,$2,$3,$4,true,$5) on conflict(account,region,image) do update set available=true,visible=case when $5 then true else vps_images.visible end",
        [a.id, r.code, i.image, i.name, !!a.auto_catalog],
      );
  }
}
export async function sync(a, p = provider(a)) {
  const data = await fetchCatalog(a, p);
  await tx((q) => storeCatalog(q, a, data));
  return { quota: data.quota, regions: data.regions };
}
export async function connectCivo(
  token,
  uid,
  make = (id, secret) => civo(id, secret),
) {
  const [sequence] = await query(
    "select nextval('provider_accounts_id_seq')::int id",
  );
  const id = sequence.id,
    secret = seal(token, "provider:" + id);
  const a = { id, secret, regions: [], auto_catalog: true };
  const data = await fetchCatalog(a, make(id, token));
  check(
    data.regions.some((r) => r.available && r.network),
    "Tidak ada region dan jaringan Civo yang tersedia",
    409,
  );
  const target = await tx(async (q) => {
    await q("select pg_advisory_xact_lock(8125)");
    const existing = await q(
      "select id,secret,regions from provider_accounts where provider='civo' for update",
    );
    const found = existing.find(
      (row) => unseal(row.secret, "provider:" + row.id) === token,
    );
    const destination = found ? { ...found, auto_catalog: true } : a;
    if (found)
      await q(
        "update provider_accounts set status='active',auto_catalog=true where id=$1",
        [found.id],
      );
    else
      await q(
        "insert into provider_accounts(id,label,provider,secret,mask,status,weight,max_instances,budget,regions,auto_catalog) values($1,$2,'civo',$3,$4,'active',1,$5,0,'{}',true)",
        [
          id,
          "Civo #" + id,
          secret,
          "****" + token.slice(-4),
          Math.max(1, data.quota.instance_count),
        ],
      );
    await storeCatalog(q, destination, data);
    await q("insert into audit_logs(aid,action) values($1,$2)", [
      uid,
      "Hubungkan provider Civo #" +
        destination.id +
        " dan aktifkan katalog otomatis",
    ]);
    return destination.id;
  });
  return {
    id: target,
    sizes: data.sizes.length,
    regions: data.regions.filter((r) => r.available && r.network).length,
  };
}
export async function account(id) {
  const [a] = await query("select * from provider_accounts where id=$1", [
    positive.parse(id),
  ]);
  check(a);
  return a;
}
export function accounts(admin) {
  admin.use("/cloud", (req, res, next) => {
    check(req.account.role === "superadmin");
    next();
  });
  admin.post("/cloud/connect-civo", async ({ body, uid }, res) => {
    const b = z
      .object({
        token: z
          .string()
          .trim()
          .regex(/^\S{12,}$/)
          .max(500),
        password: z.string().max(256),
      })
      .strict()
      .parse(body);
    const [user] = await query("select hash from admins where id=$1", [uid]);
    check(
      user && (await argon2.verify(user.hash, b.password)),
      "Verifikasi gagal",
    );
    res.json(await connectCivo(b.token, uid));
  });
  admin.get("/cloud/accounts", async (req, res) =>
    res.json(
      await query(
        "select id,label,provider,mask,status,weight,max_instances,budget,regions,quota,synced,auto_catalog from provider_accounts order by id",
      ),
    ),
  );
  admin.post("/cloud/accounts", async ({ body, uid }, res) => {
    const b = z
      .object({
        id: positive.optional(),
        provider: z.enum(names).default("civo"),
        accessKeyId: z.string().max(128).optional(),
        label,
        token: z.string().trim().max(500).optional(),
        password: z.string().max(256),
        weight: positive,
        max_instances: positive,
        budget: positive,
        regions: z.string().regex(/^[A-Za-z0-9,-]{1,200}$/),
        active: z.boolean(),
      })
      .strict()
      .parse(body);
    const [user] = await query("select hash from admins where id=$1", [uid]);
    check(await argon2.verify(user.hash, b.password), "Verifikasi gagal");
    const a = b.id ? await account(b.id) : null;
    check(!a || a.provider === b.provider);
    check(
      !b.active || b.provider === "civo",
      "Penjualan provider ini belum dibuka",
      409,
    );
    if (b.provider === "lightsail" && b.token) check(b.accessKeyId);
    check(a || b.token, "Isi token", 400);
    if (b.token) check(/^\S{12,}$/.test(b.token), "Token tidak valid", 400);
    const id =
      a?.id ||
      (await query("select nextval('provider_accounts_id_seq')::int id"))[0].id;
    const secret = b.token
      ? seal(
          b.provider === "lightsail"
            ? JSON.stringify({
                accessKeyId: b.accessKeyId,
                secretAccessKey: b.token,
              })
            : b.token,
          "provider:" + id,
        )
      : a.secret;
    await query(
      `insert into provider_accounts(id,label,provider,secret,mask,status,weight,max_instances,budget,regions) values($1,$2,$10,$3,$4,$5,$6,$7,$8,$9) on conflict(id) do update set label=$2,secret=$3,mask=$4,status=$5,weight=$6,max_instances=$7,budget=$8,regions=$9,synced=null,quota=null`,
      [
        id,
        b.label,
        secret,
        b.token ? "****" + b.token.slice(-4) : a.mask,
        b.active ? "active" : "disabled",
        b.weight,
        b.max_instances,
        b.budget,
        b.regions.split(","),
        b.provider,
      ],
    );
    res.json({ id });
  });
  for (const action of ["test", "sync"])
    admin.post("/cloud/" + action, async ({ body }, res) => {
      const a = await account(body.id);
      check(action === "test" || a.provider === "civo");
      res.json(
        action === "test"
          ? await provider(a).validateCredentials()
          : await sync(a),
      );
    });
}
