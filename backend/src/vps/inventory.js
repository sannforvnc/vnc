import { createHash, randomBytes, randomUUID } from "node:crypto";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { check, query, tx } from "../db.js";
import { verify } from "../region-admin.js";
import { account, provider, positive } from "./accounts.js";
import { event } from "./orders.js";

const digest = (code) => createHash("sha256").update(code).digest("hex");
const free =
  "not exists(select from vps_instances i where i.provider_account=c.account and i.remote_id=c.remote_id)";
export async function refresh(a, p = provider(a)) {
  check(a.provider === "civo");
  for (const r of await p.listRegions()) {
    const servers = await p.listByTag(r.code);
    await tx(async (q) => {
      await q(
        "update cloud_inventory set state='missing' where account=$1 and region=$2",
        [a.id, r.code],
      );
      for (const s of servers) {
        await q(
          `insert into cloud_inventory(account,region,remote_id,ip,hostname,slug,state,tags)
     values($1,$2,$3,$4,$5,$6,$7,$8) on conflict(account,remote_id) do update set
     ip=$4,hostname=$5,slug=$6,state=$7,tags=$8,synced=now()`,
          [
            a.id,
            r.code,
            s.id,
            s.ip || null,
            s.hostname,
            s.slug,
            s.status,
            s.tags,
          ],
        );
      }
      await q(
        "update cloud_inventory set claim_hash=null where account=$1 and region=$2 and (state<>'active' or claim_ip is distinct from ip)",
        [a.id, r.code],
      );
    });
  }
}
async function attach(q, c, uid, make) {
  const [a] = await q(
    "select * from provider_accounts where id=$1 and status='active' and provider='civo' for share",
    [c.account],
  );
  check(a);
  const p = make(a),
    s = await p.getServer(c.remote_id, c.region);
  check(
    s.id === c.remote_id && s.status === "active" && s.ip === c.address,
    "Instance belum aktif atau alamat berubah",
    409,
  );
  const id = randomUUID();
  await q(
    `insert into vps_orders(id,uid,account,region,slug,source,status,price,cost,days)
 values($1,$2,$3,$4,$5,'manual','active',$6,0,30)`,
    [id, uid, c.account, c.region, c.slug || "unknown", c.price],
  );
  await q(
    `insert into vps_instances(id,provider_account,remote_id,region,ip,tag,ready,expires,status)
 values($1,$2,$3,$4,$5,$6,now(),$7,'active')`,
    [
      id,
      c.account,
      c.remote_id,
      c.region,
      c.address,
      "manual-" + id,
      c.lease_end,
    ],
  );
  await q(
    "update cloud_inventory set claim_hash=null where account=$1 and remote_id=$2",
    [c.account, c.remote_id],
  );
  await event(q, id, "VPS ditautkan ke pelanggan #" + uid);
  await q("insert into audit_logs(action) values($1)", [
    "Klaim VPS " + id + " oleh #" + uid,
  ]);
}
export async function claim(uid, body, make = provider) {
  const code = z.string().trim().min(20).max(80).parse(body.code);
  const ip = z.ipv4().parse(body.ip);
  await tx(async (q) => {
    const [c] = await q(
      `select c.*,host(ip) address from cloud_inventory c where claim_hash=$1 and ip=$2 and claim_ip=ip and claim_until>now() and lease_end>now() and state='active' and ${free} for update`,
      [digest(code), ip],
    );
    check(c, "IP atau kode tidak berlaku");
    await attach(q, c, uid, make);
  });
}
export function inventory(admin, customer) {
  const limit = () =>
    rateLimit({
      limit: 6,
      windowMs: 60000,
      keyGenerator: (r) => String(r.uid),
    });
  customer.post("/vps/claim", limit(), async (req, res) => {
    try {
      await claim(req.uid, req.body);
    } catch (e) {
      await query("insert into audit_logs(action) values($1)", [
        "Klaim VPS ditolak #" + req.uid,
      ]);
      throw e;
    }
    res.json({ ok: true });
  });
  admin.get("/cloud/inventory", async (req, res) => {
    check(req.account.role === "superadmin");
    res.json(
      await query(
        `select c.account,c.region,c.remote_id,host(c.ip) ip,c.hostname,c.slug,c.tags,c.state,c.synced,o.uid from cloud_inventory c left join vps_instances i on i.provider_account=c.account and i.remote_id=c.remote_id left join vps_orders o on o.id=i.id order by c.synced desc`,
      ),
    );
  });
  admin.post("/cloud/inventory", limit(), async (req, res) => {
    await verify(req);
    const b = req.body,
      a = await account(positive.parse(b.account));
    check(a.provider === "civo" && a.status === "active");
    if (b.sync === true) {
      await refresh(a);
      return res.json({ ok: true });
    }
    const price = positive.parse(b.price),
      end = z.coerce.date().parse(b.end);
    check(end > new Date());
    const code = randomBytes(18).toString("base64url");
    await tx(async (q) => {
      const [c] = await q(
        `update cloud_inventory c set claim_hash=$1,claim_ip=ip,claim_until=now()+interval '15 minutes',lease_end=$2,price=$3 where account=$4 and remote_id=$5 and ip=$6 and state='active' and ${free} returning *,host(ip) address`,
        [
          digest(code),
          end,
          price,
          a.id,
          z.string().parse(b.remote),
          z.ipv4().parse(b.ip),
        ],
      );
      check(c, "VPS tidak tersedia", 409);
      if (b.email) {
        const [owner] = await q(
          "select id from users where email=$1 and not suspended",
          [z.email().parse(b.email).toLowerCase()],
        );
        check(owner, "Pelanggan tidak ditemukan", 404);
        await attach(q, c, owner.id, provider);
      }
      await q("insert into audit_logs(aid,action) values($1,$2)", [
        req.uid,
        (b.email ? "Tautkan" : "Kode klaim") + " VPS " + c.remote_id,
      ]);
    });
    res
      .set("Cache-Control", "no-store")
      .json(b.email ? { ok: true } : { code });
  });
}
