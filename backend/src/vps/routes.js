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
  customer.post("/vps/renew", limit(), async ({ uid, body }, res) =>
    res.json(await renew(uid, body)),
  );
  customer.post("/wallet/buy", limit(), async ({ uid, body }, res, next) => {
    if (body.kind !== "vps") return next();
    if (body.payment === "qris")
      check(process.env.GATEWAY_API_KEY, "QRIS belum tersedia", 503);
    const result = await checkout(uid, body);
    if (result.issue) await issueInvoice(result.invoice, result);
    res.json({ id: result.id, invoice: result.invoice });
  });
  customer.get("/vps", async ({ uid }, res) =>
    res.json(
      await query(
        `select o.id,o.status,o.source,o.created,o.price,o.invoice,p.name,p.price current_price,p.unit,p.active renewable,r.name location,m.name os,i.status state,host(i.ip) ip,i.username,i.ssh_checked,i.ssh_reachable,i.ready,i.expires,i.password is not null has_password,i.revealed is not null revealed from vps_orders o join vps_instances i using(id) join vps_plans p on p.id=o.plan join vps_regions r on r.account=o.account and r.code=o.region join vps_images m on m.account=o.account and m.region=o.region and m.image=o.image where o.uid=$1 order by o.created desc limit 100`,
        [uid],
      ),
    ),
  );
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
  const action = async ({ uid, admin, body }, res) =>
    res.json(
      await tx(async (q) => {
        const id = z.uuid().parse(body.id),
          kind = z
            .enum(
              admin
                ? ["suspend", "delete"]
                : ["start", "stop", "reboot", "delete", "ssh", "web", "rdp"],
            )
            .parse(body.action);
        const [s] = await q(
          `select i.status,i.expires from vps_orders o join vps_instances i using(id) where o.id=$1 and ($2 or o.uid=$3) and o.status='active' for update`,
          [id, admin, uid],
        );
        check(s && (admin || s.status !== "suspended"));
        if (kind === "delete") check(body.confirm === id);
        else if (!admin) check(!s.expires || s.expires > new Date());
        check(
          !(
            await q("select 1 from jobs where target=$1 and kind<>'warranty'", [
              id,
            ])
          ).length,
          "Aksi masih berjalan",
          409,
        );
        await job(q, kind, id);
        await event(q, id, "Permintaan: " + kind);
        return { ok: true };
      }),
    );
  customer.post("/vps/action", limit(), action);
  return action;
}
