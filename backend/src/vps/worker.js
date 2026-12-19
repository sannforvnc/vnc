import { activation } from "./activation.js";
import { query, tx, check } from "../db.js";
import { account, provider, sync } from "./accounts.js";
import { event, refund, job } from "./orders.js";
import { unseal } from "./crypto.js";
import { isIP } from "node:net";
const inspect = `select o.*,host(i.ip) address,i.ssh_reachable,i.ready,i.tag,i.password,i.submitted,i.remote_id,i.ssh_key_id,i.firewall_id,i.status state,r.network from vps_orders o join vps_instances i using(id) left join vps_regions r on o.account=r.account and o.region=r.code where o.id=$1`;
async function step(j, make, probe) {
  const id = j.target;
  if (["sync", "reconcile"].includes(j.kind)) {
    const a = await account(id),
      p = make(a);
    if (j.kind === "sync") await sync(a, p);
    else
      for (const r of a.regions) {
        for (const s of await p.listByTag(r)) {
          const tag = s.tags.find((t) => t.startsWith("zeta-"));
          if (tag)
            await query(
              `insert into vps_orphans(account,region,remote_id,tag) select $1,$2,$3,$4 where not exists(select 1 from vps_instances where provider_account=$1 and (remote_id=$3 or (tag=$4 and submitted is not null and remote_id is null and status='building' and exists(select 1 from vps_orders o where o.id=vps_instances.id and o.status='paid')))) on conflict(account,region,remote_id) do update set seen=now()`,
              [a.id, r, s.id, tag],
            );
        }
      }
    return j.kind === "sync" ? 86400 : 1800;
  }
  const [o] = await query(inspect, [id]);
  if (!o) {
    check(!j.action_id);
    return;
  }
  const a = await account(o.account),
    p = make(a),
    r = o.region;
  if (o.source === "manual" && ["warranty", "create"].includes(j.kind)) return;
  if (o.source === "manual" && j.kind === "delete" && !j.action_id) return;
  if (j.kind === "warranty") {
    if (
      o.status !== "active" ||
      o.state !== "active" ||
      Date.now() - o.ready.getTime() > 600000
    )
      return;
    const state = await p.getServer(o.remote_id, r);
    if (["deleted", "error"].includes(state.status)) {
      await tx(async (q) => {
        const rows = await q(
          "update vps_orders set status='warranty' where id=$1 and status='active' returning id",
          [id],
        );
        if (rows.length) {
          await refund(q, id);
          await job(q, "delete", id);
        }
      });
      return;
    }
    const reached = await probe(o, state);
    await tx(async (q) => {
      const changed = await q(
        "update vps_instances set ssh_reachable=$2,ssh_checked=now() where id=$1 and status='active' returning id",
        [id, reached],
      );
      if (changed.length && reached === false && o.ssh_reachable !== false) {
        await event(q, id, "SSH belum terjangkau");
        await q(
          "insert into notifications(uid,message) values($1,'SSH belum terjangkau. Buka VPS Saya untuk melaporkan kendala aktivasi.')",
          [o.uid],
        );
      }
    });
    if (Date.now() - o.ready.getTime() < 600000) return 60;
    return;
  }
  if (j.kind === "create") {
    if (!["paid", "provisioning"].includes(o.status)) return;
    if (Date.now() - j.created.getTime() > 600000) {
      await failOrder(id);
      return;
    }
    if (!o.submitted) {
      if ((await query("select paused from vps_policy"))[0].paused) return 20;
      const [customer] = await query(
        "select suspended,vps_verified from users where id=$1",
        [o.uid],
      );
      if (!customer || customer.suspended || !customer.vps_verified) {
        await failOrder(id);
        return;
      }
      check(a.status === "active" && a.regions.includes(r) && o.network);
    }

    if (!o.remote_id) {
      const matches = await p.listByTag(r, o.tag);
      check(matches.length <= 1);
      let remote = matches[0];
      if (!remote) {
        if (o.submitted) return 15;
        if (!o.firewall_id) {
          o.firewall_id = await p.firewall(r, o.tag, o.network);
          await query("update vps_instances set firewall_id=$2 where id=$1", [
            id,
            o.firewall_id,
          ]);
        }
        if (o.login_key && !o.ssh_key_id) {
          o.ssh_key_id = await p.sshKey(r, o.tag, o.login_key);
          await query("update vps_instances set ssh_key_id=$2 where id=$1", [
            id,
            o.ssh_key_id,
          ]);
        }
        const password = o.password ? unseal(o.password, "server:" + id) : null;
        // Durable submission barrier: never repeat a POST whose result may have been lost.
        const [claimed] = await query(
          `update vps_instances set submitted=now(),status='building' where id=$1 and submitted is null and not (select paused from vps_policy) returning id`,
          [id],
        );
        if (!claimed) return 10;
        remote = await p.createServer(o, password);
      }
      await query("update vps_instances set remote_id=$2 where id=$1", [
        id,
        remote.id,
      ]);
      return 4;
    }
    const s = await p.getServer(o.remote_id, r);
    if (["error", "deleted"].includes(s.status)) {
      await failOrder(id);
      return;
    }
    if (s.status !== "active" || !isIP(s.ip))
      return Math.min(30, j.attempts * 3 + 3);
    await tx(async (q) => {
      await q(
        `update vps_instances set status='active',ip=$2,ready=now(),expires=now()+make_interval(days=>$3) where id=$1`,
        [id, s.ip, o.days],
      );
      await q("update vps_orders set status='active' where id=$1", [id]);
      await event(q, id, "VPS aktif");
      await job(q, "warranty", id);
      await q(
        "insert into notifications(uid,message) values($1,'VPS siap. Buka VPS Saya untuk melihat akses.')",
        [o.uid],
      );
    });
    return;
  }
  if (j.kind === "delete") {
    if (j.action_id)
      check(
        j.actor.startsWith("admin:") ||
          (o.source !== "manual" && j.actor === "pelanggan:" + o.uid),
      );
    if (o.submitted && !o.remote_id) {
      const matches = await p.listByTag(r, o.tag);
      if (matches.length) {
        await event(
          query,
          id,
          "Hasil aktivasi tidak pasti. Periksa anomali provider.",
        );
        return 1800;
      }
    }
    if (o.remote_id) await remove(() => p.delete(o.remote_id, r));
    if (o.firewall_id) await remove(() => p.removeFirewall(o.firewall_id, r));
    if (o.ssh_key_id) await remove(() => p.removeKey(o.ssh_key_id, r));
    await tx(async (q) => {
      await q(
        "update vps_instances set status='deleted',password=null where id=$1",
        [id],
      );
      await q(
        "update vps_orders set status='deleted' where id=$1 and status<>'refunded'",
        [id],
      );
      await event(q, id, "VPS dihapus");
    });
    return;
  }
  if (!o.remote_id || o.status !== "active") {
    check(!j.action_id);
    return;
  }
  if (j.action_id) {
    check(o.state !== "suspended" || j.kind === "suspend");
    check(j.actor.startsWith("admin:") || j.actor === "pelanggan:" + o.uid);
    if (j.kind === "transfer") {
      check(j.actor.startsWith("admin:") && o.source === "manual");
      await tx(async (q) => {
        const [updated] = await q(
          "update vps_orders set uid=$2 where id=$1 and uid=$3 and source='manual' and status='active' and exists(select from users where id=$2 and email_verified_at is not null and not suspended) returning id",
          [id, j.payload.owner, j.payload.previous],
        );
        check(updated);
        await q("update vps_instances set password=null where id=$1", [id]);
        await q(
          "insert into notifications(uid,message) select id,'Kepemilikan VPS manual diubah admin.' from users where id=any($1::int[])",
          [[j.payload.owner, j.payload.previous]],
        );
        await q("insert into audit_logs(aid,action) values($1,$2)", [
          +j.actor.split(":")[1],
          "Alih VPS " +
            id +
            " #" +
            j.payload.previous +
            " ke #" +
            j.payload.owner,
        ]);
      });
      return;
    }
    if (j.kind === "rdns") {
      const hostname =
        "vps-" +
        id.replaceAll("-", "").slice(0, 12) +
        "." +
        new URL(process.env.PUBLIC_URL).hostname;
      await p.update(o.remote_id, r, { reverse_dns: hostname, region: r });
      return;
    }
    if (j.kind === "resize") {
      check(j.actor.startsWith("admin:") && a.status === "active");
      const [size] = await query(
        `select p.id,p.price,p.unit,m.slug,s.ram_mb-old.ram_mb ram,s.vcpu-old.vcpu cpu,s.disk_gb-old.disk_gb disk,
        m.cost*(case when m.period='month' then 1 else 744 end) cost
        from vps_plan_provider_map m join vps_plans p on p.id=m.plan
        join vps_sizes s on s.account=m.account and s.slug=m.slug
        join vps_sizes old on old.account=m.account and old.slug=$2
        where m.account=$1 and p.active and p.id=$3 and p.price=$4 and s.available and s.ram_mb>old.ram_mb and s.vcpu>=old.vcpu and s.disk_gb>=old.disk_gb`,
        [o.account, o.slug, j.payload.plan, j.payload.price],
      );
      check(size && (o.source !== "manual" || size.unit === "month"));
      const caps = await p.getCapacity(r);
      check(
        caps.ram_mb >= size.ram &&
          caps.cpu_core >= size.cpu &&
          caps.disk_gb >= size.disk,
      );
      await p.resize(o.remote_id, r, { size: size.slug, region: r });
      await query(
        "update vps_orders set slug=$2,cost=$3,plan=case when source='manual' then plan else $4 end,price=case when source='manual' then $5 else price end where id=$1",
        [id, size.slug, size.cost, size.id, size.price],
      );
      return;
    }
    if (j.kind === "tags") {
      const s = await p.getServer(o.remote_id, r);
      const tags = [
        ...s.tags.filter((t) => !t.startsWith("user-")),
        "user-" + j.payload.tag,
      ];
      await p.tags(o.remote_id, r, { tags: tags.join(",") });
      return;
    }
    if (["recovery", "normal"].includes(j.kind)) {
      await p[j.kind](o.remote_id, r);
      const { result } = await p.recoveryStatus(o.remote_id, r);
      check(String(result) === String(j.kind === "recovery"));
      await query("update vps_instances set recovery=$2 where id=$1", [
        id,
        j.kind === "recovery",
      ]);
      await p.reboot(o.remote_id, r);
      return;
    }
  }
  if (["ssh", "web", "rdp"].includes(j.kind) && o.state !== "suspended") {
    await p.preset(o.firewall_id, r, j.kind);
    await event(query, id, "Firewall: " + j.kind);
    return;
  }
  const action = {
    start: "powerOn",
    stop: "powerOff",
    suspend: "powerOff",
    reboot: "reboot",
    hard: "hard",
  }[j.kind];
  if (!action) return;
  if (o.state === "suspended" && j.kind !== "suspend") return;
  await p[action](o.remote_id, r);
  await query("update vps_instances set status=$2 where id=$1", [
    id,
    j.kind === "suspend"
      ? "suspended"
      : j.kind === "stop"
        ? "stopped"
        : "active",
  ]);
  await event(query, id, "Diproses: " + j.kind);
}
async function remove(fn) {
  try {
    await fn();
  } catch (e) {
    if (e.code !== "tidak ditemukan") throw e;
  }
}
const failOrder = (id) =>
  tx(async (q) => {
    await refund(q, id);
    await job(q, "delete", id);
  });
export async function tick(make = provider, probe = activation) {
  const [j] = await query(
    `update jobs set due=now()+interval '15 minutes',attempts=attempts+1 where id=(select id from jobs where due<=now() order by due limit 1 for update skip locked) returning *`,
  );
  if (!j) return false;
  if (j.action_id) {
    const [task] = await query(
      "update cloud_actions set status='berjalan' where request=$1 and status='menunggu' returning *",
      [j.action_id],
    );
    let failure;
    try {
      // Do not replay ambiguous writes after a crash.
      check(task);
      const pending = await step(
        { ...j, payload: task.payload, actor: task.actor },
        make,
        probe,
      );
      check(!pending);
    } catch (e) {
      failure =
        {
          kapasitas: "Kapasitas penuh atau aksi lain berlangsung",
          kuota: "Kuota habis",
          "tidak ditemukan": "Sumber daya tidak ditemukan",
        }[e.code] || "Periksa status VPS sebelum mencoba lagi";
    }
    await tx(async (q) => {
      const status = failure ? "gagal" : "selesai";
      await q("update cloud_actions set status=$2,result=$3 where request=$1", [
        j.action_id,
        status,
        failure,
      ]);
      await q("delete from jobs where id=$1", [j.id]);
      const message =
        "VPS · " + j.kind + " " + status + (failure ? ": " + failure : "");
      await event(q, j.target, message);
      if (
        ["delete", "recovery", "normal", "resize"].includes(j.kind) ||
        failure
      ) {
        await q(
          "insert into notifications(uid,message) select uid,$2 from vps_orders where id=$1",
          [j.target, message],
        );
        await q(
          "insert into email_queue(uid,email,kind,detail,priority) select u.id,u.email,'vps_action',$2,2 from vps_orders o join users u on o.uid=u.id where o.id=$1 and u.email_verified_at is not null",
          [j.target, message],
        );
      }
    });
    return true;
  }
  let delay;
  try {
    delay = await step(j, make, probe);
  } catch {
    if (j.kind === "create" && Date.now() - j.created.getTime() > 600000)
      await failOrder(j.target);
    else if (["sync", "reconcile", "delete"].includes(j.kind) || j.attempts < 6)
      delay = Math.min(300, 2 ** j.attempts);
    else if (j.kind === "create") await failOrder(j.target);
    else await event(query, j.target, "Aksi gagal: " + j.kind);
  }
  if (delay)
    await query(
      "update jobs set due=now()+make_interval(secs=>$2) where id=$1",
      [j.id, delay],
    );
  else await query("delete from jobs where id=$1", [j.id]);
  return true;
}
export function startVps() {
  let scheduled = 0;
  async function loop() {
    try {
      if (Date.now() > scheduled) {
        await query(
          `insert into jobs(kind,target) select k,id::text from provider_accounts cross join unnest(array['sync','reconcile']) k where status='active' on conflict do nothing`,
        );
        await query(
          `insert into jobs(kind,target) select case when o.source='manual' then 'suspend' else 'delete' end,i.id::text from vps_instances i join vps_orders o using(id) where expires<now()-interval '1 day' and i.status<>'deleted' and (o.source<>'manual' or i.status in ('active','stopped')) and not exists(select from jobs where target=i.id::text) on conflict do nothing`,
        );
        await query(
          `update vps_orders o set status='cancelled' from invoices i where o.invoice=i.id and o.status='pending' and (i.gateway='zetapay' or i.provider is null) and (i.status='FAILED' or (i.status='EXPIRED' and i.payment_poll_verified_at>i.expires+interval '10 minutes'))`,
        );
        await query(
          `insert into notifications(uid,message) select o.uid,case when o.source='manual' then 'VPS segera berakhir. Layanan ditangguhkan setelah tenggang 24 jam.' else 'VPS segera berakhir. Cadangkan data sebelum dihapus setelah tenggang 24 jam.' end from vps_orders o join vps_instances i using(id) where i.expires between now() and now()+interval '1 day' and o.status='active' and not exists(select 1 from notifications n where n.uid=o.uid and n.message like 'VPS segera berakhir%' and n.created>now()-interval '1 day')`,
        );
        await query(`insert into email_queue(uid,email,kind,detail,dedup,priority)
        select u.id,u.email,'vps_action','Masa sewa VPS manual tersisa kurang dari sehari. Perpanjang melalui VPS Saya.',concat('lease:',o.id,':',extract(epoch from i.expires)),3
        from vps_orders o join vps_instances i using(id) join users u on u.id=o.uid where o.source='manual' and o.status='active' and u.email_verified_at is not null and i.expires between now() and now()+interval '24 hours' on conflict do nothing`);
        scheduled = Date.now() + 60000;
      }
      await tick();
    } catch {
      console.warn("Antrean VPS tertunda");
    } finally {
      setTimeout(loop, 1500).unref();
    }
  }
  loop();
}
