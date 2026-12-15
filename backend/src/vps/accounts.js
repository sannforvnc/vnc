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
export async function sync(a, p = provider(a)) {
  const { regions, quota } = await p.validateCredentials(),
    sizes = await p.listSizes();
  for (const r of regions) {
    if (!a.regions.includes(r.code) || !r.available) continue;
    r.network = await p.network(r.code);
    r.images = await p.listImages(r.code);
  }
  await tx(async (q) => {
    const rows = await q(
      "update provider_accounts set quota=$2,synced=now() where id=$1 and secret=$3 returning id",
      [a.id, quota, a.secret],
    );
    check(rows.length);
    for (const table of ["vps_regions", "vps_sizes", "vps_images"])
      await q(`update ${table} set available=false where account=$1`, [a.id]);
    for (const s of sizes)
      await q(
        "insert into vps_sizes values($1,$2,$3,$4,$5,true) on conflict(account,slug) do update set ram_mb=$3,vcpu=$4,disk_gb=$5,available=true",
        [a.id, s.slug, s.ram, s.cpu, s.disk],
      );
    for (const r of regions) {
      await q(
        "insert into vps_regions(account,code,name,country,network,available) values($1,$2,$3,$4,$5,$6) on conflict(account,code) do update set network=$5,available=$6",
        [
          a.id,
          r.code,
          r.name,
          r.country,
          r.network,
          !!r.network && r.available,
        ],
      );
      for (const i of r.images || [])
        await q(
          "insert into vps_images(account,region,image,name,available) values($1,$2,$3,$4,true) on conflict(account,region,image) do update set available=true",
          [a.id, r.code, i.image, i.name],
        );
    }
  });
  return { quota, regions };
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
  admin.get("/cloud/accounts", async (req, res) =>
    res.json(
      await query(
        "select id,label,provider,mask,status,weight,max_instances,budget,regions,quota,synced from provider_accounts order by id",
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
