// Optional managed fulfilment for operator-approved orders. A timeout after
// submission is ambiguous: reconcile by tag and never submit another VM.
use super::*;
use reqwest::{Client, Method};
use serde_json::{Value, json};
const FAILED: Error = Error(503, "Periksa konfigurasi atau kuota VPS.");
pub(super) struct Provider {
    api: String,
    client: Client,
    key: String,
    region: String,
    network: String,
    firewall: String,
    image: String,
    size: String,
    plan: i32,
}
impl Provider {
    pub(super) fn configured(live: bool) -> Result<Self> {
        let setting = |k| {
            env::var(k)
                .ok()
                .filter(|s| !s.trim().is_empty())
                .ok_or(FAILED)
        };
        let (api, key) = if live {
            ("https://api.civo.com/v2".to_owned(), setting("CIVO_TOKEN")?)
        } else {
            let port = setting("ZETA_CIVO_FIXTURE_PORT")?
                .parse::<u16>()
                .map_err(|_| FAILED)?;
            (format!("http://127.0.0.1:{port}"), "fixture".into())
        };
        Ok(Self {
            api,
            key,
            client: Client::builder()
                .timeout(Duration::from_secs(10))
                .redirect(reqwest::redirect::Policy::none())
                .no_proxy()
                .build()
                .map_err(|_| FAILED)?,
            region: setting("CIVO_REGION")?,
            network: setting("CIVO_NETWORK")?,
            firewall: setting("CIVO_FIREWALL")?,
            image: setting("CIVO_IMAGE")?,
            size: setting("CIVO_SIZE")?,
            plan: setting("CIVO_PLAN")?.parse().map_err(|_| FAILED)?,
        })
    }
    async fn call(&self, method: Method, path: &str, data: Option<Value>) -> Result<Value> {
        let mut req = self
            .client
            .request(method.clone(), format!("{}/{path}", self.api))
            .query(&[("region", &self.region)])
            .bearer_auth(&self.key);
        if let Some(body) = data {
            req = req.json(&body)
        }
        let res = req.send().await.map_err(|_| FAILED)?;
        if method == Method::DELETE
            && (res.status().is_success() || res.status() == StatusCode::NOT_FOUND)
        {
            return Ok(Value::Null);
        }
        res.error_for_status()
            .map_err(|_| FAILED)?
            .json()
            .await
            .map_err(|_| FAILED)
    }
    pub(super) async fn approve(&self, db: &PgPool, id: &str, aid: i32) -> Result<()> {
        let mut tx = db.begin().await?;
        sqlx::query("select id from vps_policy where not paused for update")
            .fetch_one(&mut *tx)
            .await?;
        let (ram,cpu,disk)=sqlx::query_as::<_,(i32,i32,i32)>("select p.ram_mb,p.vcpu,coalesce(p.disk_gb,1) from vps_orders o join vps_plans p on p.id=o.plan join users u on u.id=o.uid where o.id::text=$1 and o.plan=$2 and o.region=$3 and o.status='review' and o.source='manual' and o.slug='manual' and o.login_key is not null and u.vps_verified and not u.suspended for update of o").bind(id).bind(self.plan).bind(&self.region).fetch_optional(&mut *tx).await?.ok_or(Error(409,"Pesanan tidak sesuai dengan region dan paket terkelola."))?;
        let cost = env::var("CIVO_ORDER_CENTS")
            .ok()
            .and_then(|v| v.parse::<i32>().ok())
            .filter(|v| *v > 0)
            .ok_or(FAILED)?;
        let cap = sqlx::query_scalar::<_, i64>("select cap from portal_ops for update")
            .fetch_one(&mut *tx)
            .await?;
        if sqlx::query("insert into provision_budget(target,day,cents) select $1::text::uuid,(now() at time zone 'Asia/Jakarta')::date,$2::int where $3::bigint >= $2::int+(select coalesce(sum(cents),0) from provision_budget where day=(now() at time zone 'Asia/Jakarta')::date)").bind(id).bind(cost).bind(cap).execute(&mut *tx).await?.rows_affected()==0{
            sqlx::query("insert into portal_alerts(kind) values('Batas biaya Civo tercapai') on conflict(kind) do update set pending=true").execute(&mut *tx).await?;
            tx.commit().await?;
            return Err(Error(409,"Batas harian Civo tercapai."))
        }
        let quota = self.call(Method::GET, "quota", None).await?;
        for (resource, n) in [
            ("instance_count", 1),
            ("ram_mb", ram),
            ("cpu_core", cpu),
            ("disk_gb", disk),
        ] {
            let limit = quota[format!("{resource}_limit")].as_i64().ok_or(FAILED)?;
            let used = quota[format!("{resource}_usage")].as_i64().ok_or(FAILED)?;
            if used < 0 || limit.saturating_sub(used) < i64::from(n) {
                return Err(FAILED);
            }
        }
        sqlx::query("insert into vps_instances(id,provider_account,region,username,tag,status,firewall_id) select id,account,region,'zeta','rust-'||id,'queued',$2 from vps_orders where id::text=$1").bind(id).bind(&self.firewall).execute(&mut *tx).await?;
        sqlx::query("update vps_orders set status='provisioning',aid=$2 where id::text=$1")
            .bind(id)
            .bind(aid)
            .execute(&mut *tx)
            .await?;
        sqlx::query("insert into audit_logs(aid,action) values($1,$2)")
            .bind(aid)
            .bind(format!("Aktivasi terkelola {id}"))
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }
    async fn step(&self, db: &PgPool, id: &str) -> Result<()> {
        let row=sqlx::query("select i.tag,i.remote_id,i.ssh_key_id,i.submitted is not null as sent,i.status,i.expires<=now() as expired,o.login_key,i.firewall_id,not u.suspended and u.vps_verified and not l.paused as allowed from vps_instances i join vps_orders o using(id) join users u on u.id=o.uid cross join vps_policy l where i.id::text=$1 and i.tag='rust-'||i.id and i.region=$2 and o.plan=$3 and o.source='manual'").bind(id).bind(&self.region).bind(self.plan).fetch_one(db).await?;
        let tag: &str = row.get("tag");
        let state: &str = row.get("status");
        let remote: Option<String> = row.get("remote_id");
        let mut ssh: Option<String> = row.get("ssh_key_id");
        if state == "active" && row.get::<Option<bool>, _>("expired") != Some(true) {
            return Ok(());
        }
        if state == "queued" {
            if !row.get::<bool, _>("allowed")
                || row.get::<String, _>("firewall_id") != self.firewall
            {
                return Err(FAILED);
            }
            let public: &str = row.get("login_key");
            if ssh.is_none() {
                let keys = self.call(Method::GET, "sshkeys", None).await?;
                let key = match keys
                    .as_array()
                    .ok_or(FAILED)?
                    .iter()
                    .find(|k| k["name"] == tag)
                {
                    Some(k) if k["public_key"] == public => k.clone(),
                    Some(_) => return Err(FAILED),
                    None => {
                        self.call(
                            Method::POST,
                            "sshkeys",
                            Some(json!({"name":tag,"public_key":public})),
                        )
                        .await?
                    }
                };
                ssh = Some(identifier(&key)?);
            }
            if sqlx::query("update vps_instances set status='building',ssh_key_id=$2,submitted=now() where id::text=$1 and submitted is null and status='queued' and not (select paused from vps_policy)").bind(id).bind(&ssh).execute(db).await?.rows_affected()!=1{return Ok(())}
            let created=self.call(Method::POST,"instances",Some(json!({"hostname":format!("vps-{}",&id[..12]),"size":self.size,"network_id":self.network,"template_id":self.image,"region":self.region,"public_ip":"create","initial_user":"zeta","ssh_key_id":ssh,"firewall_id":self.firewall,"tags":tag,"script":"#!/bin/bash\nset -eu\ninstall -d /etc/ssh/sshd_config.d\nprintf 'PasswordAuthentication no\\nKbdInteractiveAuthentication no\\n' >/etc/ssh/sshd_config.d/00-zetavnc.conf\nsshd -t && systemctl reload ssh"}))).await?;
            return remember(db, id, identifier(&created)?).await;
        }
        if !row.get::<bool, _>("sent") {
            return Err(FAILED);
        }
        let Some(remote) = remote else {
            let found = self
                .call(Method::GET, &format!("instances?tags={tag}"), None)
                .await?;
            let matches: Vec<_> = found["items"]
                .as_array()
                .ok_or(FAILED)?
                .iter()
                .filter(|v| tagged(v, tag))
                .collect();
            if matches.len() != 1 {
                return Err(FAILED);
            }
            return remember(db, id, identifier(matches[0])?).await;
        };
        let path = format!("instances/{remote}");
        if state == "deleting" {
            self.call(Method::DELETE, &path, None).await?;
            if let Some(key) = ssh {
                self.call(Method::DELETE, &format!("sshkeys/{key}"), None)
                    .await?;
            }
            sqlx::query("with gone as (update vps_instances set status='deleted' where id::text=$1 and status='deleting' returning id) update vps_orders set status='deleted' where status<>'refunded' and id in (select id from gone)").bind(id).execute(db).await?;
            return Ok(());
        }
        let vm = self.call(Method::GET, &path, None).await?;
        if identifier(&vm)? != remote || !tagged(&vm, tag) {
            return Err(FAILED);
        }
        if state == "active" {
            sqlx::query("update vps_instances set status='deleting' where id::text=$1 and status='active' and expires<=now()").bind(id).execute(db).await?;
        } else if state == "building" && vm["status"] == "ERROR" {
            sqlx::query("with failed as (
              update vps_instances set status='deleting' where id::text=$1 and status='building' returning id
            ), refunded as (
              update vps_orders set status='refunded' where id in (select id from failed) and status='provisioning' returning id,uid,price
            ), credited as (
              update users u set balance=balance+o.price from refunded o where u.id=o.uid returning o.*,u.balance
            ) insert into wallet_entries(id,uid,kind,amount,balance_after,vps_order,note)
              select gen_random_uuid(),uid,'refund',price,balance,id,'Aktivasi gagal' from credited").bind(id).execute(db).await?;
        } else if state == "building" && vm["status"] == "ACTIVE" {
            let ip = vm["public_ip"]
                .as_str()
                .ok_or(FAILED)?
                .parse::<std::net::IpAddr>()
                .map_err(|_| FAILED)?;
            sqlx::query("with ready as (update vps_instances i set status='active',ip=$2::text::inet,ready=now(),expires=now()+o.days*interval '24 hours' from vps_orders o where o.id=i.id and i.id::text=$1 and i.status='building' returning i.id) update vps_orders set status='active' where id in (select id from ready)").bind(id).bind(ip.to_string()).execute(db).await?;
        }
        Ok(())
    }
    pub(super) async fn run(self, db: PgPool) {
        loop {
            if let Ok(ids)=sqlx::query_scalar::<_,String>("select id::text from vps_instances where tag='rust-'||id and (status in ('queued','building','deleting') or (status='active' and expires<=now()))").fetch_all(&db).await{
            for id in ids{
                if self.step(&db,&id).await.is_err(){eprintln!("Periksa aktivasi {id}")}
            }
        }
            tokio::time::sleep(Duration::from_secs(
                if self.api.starts_with("http://127.") {
                    1
                } else {
                    15
                },
            ))
            .await;
        }
    }
}
fn tagged(vm: &Value, tag: &str) -> bool {
    vm["tags"]
        .as_array()
        .is_some_and(|items| items.iter().any(|item| item == tag))
}
fn identifier(v: &Value) -> Result<String> {
    v["id"]
        .as_str()
        .filter(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'))
        .map(String::from)
        .ok_or(FAILED)
}
async fn remember(db: &PgPool, id: &str, remote: String) -> Result<()> {
    sqlx::query("update vps_instances set remote_id=$2 where id::text=$1 and remote_id is null and status='building'").bind(id).bind(remote).execute(db).await?;
    Ok(())
}
