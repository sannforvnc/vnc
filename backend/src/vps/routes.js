import { selection } from "../gateways/index.js";
import { internal, publicServer, publicId } from "./public.js";
import { account, provider } from "./accounts.js";
import { verify } from "../region-admin.js";
import { rateLimit } from "express-rate-limit";
import argon2 from "argon2";
import { z } from "zod";
import { query, check, tx } from "../db.js";
import { checkout, event, job, renew } from "./orders.js";
import { issueInvoice } from "../pay.js";
import { unseal } from "./crypto.js";
const limit = () =>
  rateLimit({ windowMs: 60000, limit: 10, keyGenerator: (r) => String(r.uid) });
export function vps(customer) {
  customer.use("/vps", (req, res, next) => {
    if (req.body?.id) req.body.id = internal(req.body.id);
    next();
  });
  customer.post("/vps/renew", limit(), async ({ uid, body }, res) =>
    res.json(await renew(uid, body)),
  );
  customer.post("/wallet/buy", limit(), async ({ uid, body }, res, next) => {
    if (body.kind !== "vps") return next();
    if (body.payment === "qris") await selection(body);
    const result = await checkout(uid, body);
    if (result.issue) await issueInvoice(result.invoice, result);
    res.json({ id: publicId(result.id), invoice: result.invoice });
  });
  customer.get("/vps", async ({ uid }, res) =>
    res.json(
      (
        await query(
          `select o.id,o.status,o.source,o.created,o.price,o.invoice,p.name,case when o.source='manual' then o.price else p.price end current_price,coalesce(p.unit,'month') unit,coalesce(p.active,true) renewable,
        sz.ram_mb,sz.vcpu,sz.disk_gb,i.recovery,
        exists(select from jobs where target=o.id::text and kind<>'warranty') busy,
        (select json_agg(h) from (select kind,status,created,result,split_part(actor,':',1) actor from cloud_actions where target=o.id order by created desc limit 12) h) history,r.name location,m.name os,i.status state,host(i.ip) ip,i.username,i.ssh_checked,i.ssh_reachable,i.ready,i.expires,i.password is not null has_password,i.revealed is not null revealed from vps_orders o join vps_instances i using(id) left join vps_sizes sz on sz.account=o.account and sz.slug=o.slug left join vps_plans p on p.id=o.plan left join vps_regions r on r.account=o.account and r.code=o.region left join vps_images m on m.account=o.account and m.region=o.region and m.image=o.image where o.uid=$1 order by o.created desc limit 100`,
          [uid],
        )
      ).map(publicServer),
    ),
  );
  customer.post("/vps/status", limit(), async ({ uid, body }, res) => {
    const id = z.uuid().parse(body.id);
    const [o] = await query(
      "select o.account,o.region,i.remote_id,i.status from vps_orders o join vps_instances i using(id) where o.uid=$1 and o.id=$2 and o.status='active' and i.status in ('active','stopped') and i.expires>now()",
      [uid, id],
    );
    check(o?.remote_id);
    const a = await account(o.account);
    check(a.status === "active");
    const p = provider(a);
    let state;
    try {
      state = (await p.getServer(o.remote_id, o.region)).status;
    } catch (e) {
      if (e.code !== "tidak ditemukan") throw e;
      state = "deleted";
    }
    if (["active", "stopped", "deleted"].includes(state)) {
      const value = state === "deleted" ? "missing" : state;
      await tx(async (q) => {
        const rows = await q(
          "update vps_instances i set status=$2 from vps_orders o where o.id=i.id and i.id=$1 and o.uid=$3 and i.remote_id=$4 and i.status=$5 and not exists(select 1 from jobs where target=i.id::text and kind<>'warranty') returning i.id",
          [id, value, uid, o.remote_id, o.status],
        );
        if (value === "missing" && rows.length) {
          await q("insert into audit_logs(action) values($1)", [
            "VPS tidak ditemukan " + id,
          ]);
          await q(
            "insert into notifications(uid,message) values($1,'VPS tidak ditemukan. Hubungi bantuan.')",
            [uid],
          );
        }
      });
    }
    res.json({ ok: true });
  });
  customer.post("/vps/password", limit(), async ({ uid, body }, res) =>
    res.json(
      await tx(async (q) => {
        const id = z.uuid().parse(body.id);
        const [s] = await q(
          `select i.password,i.revealed,u.hash from vps_instances i join vps_orders o using(id) join users u on u.id=o.uid where o.uid=$1 and i.id=$2 and i.status in ('active','stopped') and (i.expires is null or i.expires>now()) for update of i`,
          [uid, id],
        );
        check(s?.password);
        if (s.revealed)
          check(
            s.hash &&
              (await argon2.verify(
                s.hash,
                z.string().max(256).parse(body.password),
              )),
          );
        await q("update vps_instances set revealed=now() where id=$1", [id]);
        await event(q, id, "Akses ditampilkan");
        return { password: unseal(s.password, "server:" + id) };
      }),
    ),
  );
  const action = async (req, res) => {
    const { uid, admin, body } = req;
    if (admin) await verify(req);
    const actor = (admin ? "admin:" : "pelanggan:") + uid;
    res.json(
      await tx(async (q) => {
        const id = z.uuid().parse(body.id),
          kind = z
            .enum([
              "start",
              "stop",
              "reboot",
              "hard",
              "recovery",
              "normal",
              "delete",
              "ssh",
              "web",
              "rdp",
              "tags",
              "rdns",
              ...(admin ? ["suspend", "resize", "transfer"] : []),
            ])
            .parse(body.action);
        const [s] = await q(
          `select i.status,i.expires,o.source,i.firewall_id,o.uid from vps_orders o join vps_instances i using(id) where o.id=$1 and ($2 or o.uid=$3) and o.status='active' for update`,
          [id, admin, uid],
        );
        check(s && (admin || ["active", "stopped"].includes(s.status)));
        const request = z.uuid().parse(body.requestId);
        const [prior] = await q(
          "select * from cloud_actions where request=$1",
          [request],
        );
        if (prior) {
          check(
            prior.actor === actor && prior.target === id && prior.kind === kind,
          );
          return { ok: true, status: prior.status };
        }
        if (kind === "delete") {
          check(admin || s.source !== "manual");
          check(
            body.confirm === publicServer({ id }).hostname,
            "Nama host tidak cocok",
            400,
          );
        } else if (!admin) check(!s.expires || s.expires > new Date());
        if (["stop", "hard", "suspend", "recovery", "normal"].includes(kind))
          check(body.confirm === true, "Konfirmasi diperlukan", 400);
        if (["ssh", "web", "rdp"].includes(kind))
          check(s.firewall_id, "Firewall khusus belum tersedia", 409);
        if (kind === "hard") {
          const [prev] = await q(
            "select kind,status from cloud_actions where target=$1 and kind in ('reboot','hard') order by created desc limit 1",
            [id],
          );
          check(
            prev?.kind === "reboot" && prev.status === "gagal",
            "Coba mulai ulang biasa dahulu",
            409,
          );
          check(
            !(
              await q(
                "select from cloud_actions where target=$1 and kind='hard' and created>now()-interval '2 minutes'",
                [id],
              )
            ).length,
            "Tunggu dua menit",
            429,
          );
        }
        await q("select pg_advisory_xact_lock(326,hashtext($1))", [actor]);
        check(
          (
            await q(
              "select count(*) n from cloud_actions where actor=$1 and created>now()-interval '24 hours'",
              [actor],
            )
          )[0].n < 100,
          "Batas aksi harian",
          429,
        );
        check(
          !(
            await q("select from jobs where target=$1 and kind<>'warranty'", [
              id,
            ])
          ).length,
          "Aksi masih berjalan",
          409,
        );
        let payload =
          kind === "tags"
            ? {
                tag: z
                  .string()
                  .regex(/^[a-z0-9]{1,24}$/)
                  .parse(body.tag),
              }
            : null;
        if (kind === "transfer") {
          check(
            admin &&
              s.source === "manual" &&
              body.confirm === publicServer({ id }).hostname,
          );
          const [owner] = await q(
            "select id from users where email=$1 and not suspended and email_verified_at is not null",
            [z.email().parse(body.email).toLowerCase()],
          );
          check(
            owner && owner.id !== s.uid,
            "Pilih pemilik baru dengan email terverifikasi",
            400,
          );
          payload = { previous: s.uid, owner: owner.id };
        }
        if (kind === "resize") {
          check(admin && body.confirm === true);
          payload = {
            plan: z.number().int().positive().parse(body.plan),
            price: z.number().positive().parse(body.price),
          };
        }
        await q(
          "insert into cloud_actions(request,target,actor,kind,payload) values($1,$2,$3,$4,$5)",
          [request, id, actor, kind, payload],
        );
        await q("insert into jobs(kind,target,action_id) values($1,$2,$3)", [
          kind,
          id,
          request,
        ]);
        await event(q, id, "Permintaan " + actor + ": " + kind);
        return { ok: true, status: "menunggu" };
      }),
    );
  };
  customer.post("/vps/action", limit(), action);
  return action;
}
