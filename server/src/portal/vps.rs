use super::*;
use base64::{Engine, engine::general_purpose::STANDARD};

pub(super) async fn list(State(app): State<App>, Extension(u): Extension<User>) -> Result<Markup> {
    let uid = customer(&u)?;
    let offers=sqlx::query_as::<_,(i32,String,i32,i32,String)>("select p.id,r.name,p.price,case p.unit when 'day' then 1 when 'week' then 7 else 30 end,gen_random_uuid()::text from vps_plans p cross join vps_regions r join provider_accounts a on a.id=r.account cross join vps_policy l where a.provider='manual' and a.status='active' and r.visible and r.available and not l.paused and p.active and p.unit is not null order by p.price").fetch_all(&app.db).await?;
    let orders=sqlx::query_as::<_,(String,String,String,String,String)>("select o.id::text,o.status,coalesce(host(i.ip),''),coalesce(i.username,''),coalesce(to_char(i.expires at time zone 'Asia/Jakarta','DD Mon YYYY HH24:MI'),'') from vps_orders o left join vps_instances i using(id) where o.uid=$1 order by o.created desc limit 100").bind(uid).fetch_all(&app.db).await?;
    Ok(page(
        "VPS",
        html! {(menu()) h1{"VPS saya"}
        @for (id,status,ip,user,until) in orders{article.card{code{(id)}p{(status)}@if status=="active"{p{(user)"@"(ip)" · hingga "(until)" WIB"}}}}
        h2{"Sewa VPS"}p{"Verifikasi melalui bantuan. Admin akan memasang kunci publik SSH Anda sebelum masa sewa dimulai."}
        @if offers.is_empty(){p.card{"Belum ada penawaran tersedia."}}
        div.grid{@for (plan,region,price,days,id) in offers{form.card method="post"{h2{"Paket "(plan)" · "(region)}p{(days)" hari · "(rupiah(price))}
        input type="hidden" name="id" value=(id);input type="hidden" name="plan" value=(plan);input type="hidden" name="region" value=(region);input type="hidden" name="price" value=(price);
        label{"Kunci publik Ed25519" input required name="key";} label{input required type="checkbox" name="terms";" Setuju dengan biaya dan masa sewa"}button{"Bayar dengan saldo"}}}}
        },
    ))
}
#[derive(Deserialize)]
pub(super) struct Order {
    id: String,
    plan: i32,
    region: String,
    price: i32,
    key: String,
    terms: String,
}
pub(super) async fn buy(
    State(app): State<App>,
    Extension(u): Extension<User>,
    Form(f): Form<Order>,
) -> Result {
    let uid = customer(&u)?;
    let key = f
        .key
        .trim()
        .strip_prefix("ssh-ed25519 ")
        .and_then(|v| STANDARD.decode(v).ok())
        .ok_or(Error(400, "Kunci publik tidak valid."))?;
    if key.len() != 51 || !key.starts_with(b"\0\0\0\x0bssh-ed25519\0\0\0\x20") || f.terms != "on" {
        return Err(Error(400, "Periksa kunci dan ketentuan."));
    }
    let mut tx = app.db.begin().await?;
    sqlx::query("select id from vps_policy for update")
        .execute(&mut *tx)
        .await?;
    let id=sqlx::query_scalar::<_,String>("insert into vps_orders(id,uid,plan,account,region,slug,source,status,price,cost,days,login_key,terms_at)
 select $1::text::uuid,$2,p.id,a.id,r.code,'manual','manual','review',p.price,0,case p.unit when 'day' then 1 when 'week' then 7 else 30 end,$6,now()
 from vps_plans p cross join vps_regions r join provider_accounts a on a.id=r.account cross join vps_policy l
 where p.id=$3 and p.active and p.price=$4 and p.unit is not null and r.name=$5 and r.visible and r.available and a.provider='manual' and a.status='active' and not l.paused
 and l.per_user>(select count(*) from vps_orders where uid=$2 and status not in ('deleted','cancelled','refunded','pending'))
 and l.hourly>(select count(*) from vps_orders where created>now()-interval '1 hour')
 and a.max_instances>(select count(*) from vps_orders where account=a.id and status not in ('deleted','cancelled','refunded'))
 order by a.id limit 1 on conflict do nothing returning id::text").bind(&f.id).bind(uid).bind(f.plan).bind(f.price).bind(f.region).bind(f.key.trim()).fetch_optional(&mut *tx).await?.ok_or(Error(409,"Periksa pesanan atau stok VPS."))?;
    if sqlx::query("with charged as (update users set balance=balance-$2::int where id=$1 and not suspended and vps_verified and balance>=$2::int returning balance) insert into wallet_entries(id,uid,kind,amount,balance_after,vps_order,note) select gen_random_uuid(),$1,'vps',-$2::int,balance,$3::text::uuid,'Sewa VPS' from charged").bind(uid).bind(f.price).bind(id).execute(&mut *tx).await?.rows_affected()!=1{return Err(Error(409,"Periksa verifikasi VPS dan saldo."))}
    tx.commit().await?;
    Ok(Redirect::to("/vps").into_response())
}
pub(super) async fn panel(State(app): State<App>, Extension(u): Extension<User>) -> Result<Markup> {
    admin::only(&u)?;
    let rows=sqlx::query_as::<_,(String,i32,String,String,String,String)>("select o.id::text,o.uid,o.region,o.login_key,p.name,o.status from vps_orders o join vps_plans p on p.id=o.plan where o.source='manual' and o.slug='manual' and o.status in ('active','review','provisioning') order by created").fetch_all(&app.db).await?;
    let plans = sqlx::query_as::<_, (i32, String)>(
        "select id,name from vps_plans where unit is not null order by id",
    )
    .fetch_all(&app.db)
    .await?;
    Ok(page(
        "Kelola VPS",
        html! {a href="/admin"{"Admin"} h1{"Pesanan VPS"}
        form.card method="post"{label{"ID pelanggan terverifikasi" input required type="number" name="uid";}button name="action" value="verify"{"Verifikasi VPS"}}
        form.card method="post"{label{"Region" input name="region" required maxlength="50";}label{"Kuota regional" input name="capacity" type="number" min="1" max="100" required;}label{"Paket" select name="plan"{@for (id,name) in plans{option value=(id){(name)}}}}button name="action" value="publish"{"Aktifkan penjualan dan paket"}}
        form method="post"{button name="action" value="pause"{"Jeda penjualan VPS"}}
        @for (id,uid,region,key,plan,state) in rows{article.card{p{"#"(uid)" · "(plan)" · "(region)" · "(state)}code{(id)}
        @if state=="review"{code{(key)}form method="post"{input type="hidden" name="id" value=(id);label{"Alamat IP" input name="ip";}label{"Nama pengguna" input name="username";}button name="action" value="activate"{"Kunci terpasang, aktifkan"}@if env::var_os("CIVO_TOKEN").is_some()||env::var_os("ZETA_CIVO_FIXTURE_PORT").is_some(){button name="action" value="managed"{"Setujui biaya dan buat VPS terkelola"}}button name="action" value="refund"{"Kembalikan saldo"}}}
        @else if state=="active"{form method="post"{input type="hidden" name="id" value=(id);button name="action" value="close"{"Konfirmasi server kedaluwarsa sudah dihapus"}}}}}
        },
    ))
}
#[derive(Deserialize)]
pub(super) struct Change {
    action: String,
    id: Option<String>,
    uid: Option<i32>,
    ip: Option<String>,
    username: Option<String>,
    region: Option<String>,
    plan: Option<i32>,
    capacity: Option<i32>,
}
pub(super) async fn change(
    State(app): State<App>,
    Extension(u): Extension<User>,
    Form(f): Form<Change>,
) -> Result {
    admin::only(&u)?;
    let id = f.id.unwrap_or_default();
    if f.action == "managed" {
        civo::Provider::configured(env::var("PGDATABASE").as_deref() == Ok("zeta_rust_site"))?
            .approve(&app.db, &id, u.id)
            .await?;
        return Ok(Redirect::to("/admin/vps").into_response());
    }
    let mut tx = app.db.begin().await?;
    let bad = Error(400, "Periksa isian VPS.");
    let result=match f.action.as_str(){
 "verify"=>sqlx::query("update users set vps_verified=true where id=$1 and not suspended").bind(f.uid).execute(&mut *tx).await?,
 "pause"=>sqlx::query("update vps_policy set paused=true").execute(&mut *tx).await?,
 "publish"=>{
 let r=f.region.filter(|v| !v.trim().is_empty() && v.len()<=50).ok_or(bad)?;
 let n=f.capacity.filter(|v|(1..=100).contains(v)).ok_or(Error(400,"Periksa kapasitas."))?;
 sqlx::query("update vps_policy set paused=false").execute(&mut *tx).await?;
 sqlx::query("with stock as (insert into provider_accounts(provider,label,secret,mask,status,max_instances,budget,regions) values('manual','manual:'||$1,'{}','-','active',$2,0,array[$1]) on conflict(label) do update set max_instances=$2 where provider_accounts.provider='manual' returning id) insert into vps_regions(account,code,name,available,visible) select id,$1,$1,true,true from stock on conflict(account,code) do update set visible=true").bind(r).bind(n).execute(&mut *tx).await?;
 sqlx::query("update vps_plans set active=true where id=$1 and unit is not null").bind(f.plan).execute(&mut *tx).await?
 }
 "refund"=>sqlx::query("with o as (update vps_orders set status='refunded' where source='manual' and slug='manual' and status='review' and id::text=$1 returning uid,price,id), credited as (update users u set balance=balance+o.price from o where u.id=o.uid returning o.*,u.balance) insert into wallet_entries(id,uid,kind,amount,balance_after,vps_order,note) select gen_random_uuid(),uid,'refund',price,balance,id,'Pengembalian VPS' from credited").bind(&id).execute(&mut *tx).await?,
 "activate"=>{
 let ip=f.ip.and_then(|v|v.parse::<std::net::IpAddr>().ok()).ok_or(bad)?;
 let name=f.username.filter(|v|!v.is_empty()&&v.len()<=32&&v.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'-')).ok_or(Error(400,"Periksa nama."))?;
 sqlx::query("with o as (update vps_orders set status='active' where id::text=$1 and source='manual' and slug='manual' and status='review' and exists(select 1 from users where users.id=vps_orders.uid and not suspended and vps_verified) returning *) insert into vps_instances(id,provider_account,region,ip,username,tag,ready,expires,status) select id,account,region,$2::text::inet,$3,'manual-'||id,now(),now()+days*interval '24 hours','active' from o").bind(&id).bind(ip.to_string()).bind(name).execute(&mut *tx).await?
 }
 "close"=>sqlx::query("with closed as (update vps_instances set status='deleted' where id::text=$1 and expires<=now() and tag='manual-'||id and status='active' returning id) update vps_orders set status='deleted' where id in (select id from closed) and source='manual'").bind(&id).execute(&mut *tx).await?,
 _=>return Err(bad)
 };
    if result.rows_affected() != 1 {
        return Err(Error(409, "Tindakan tidak tersedia."));
    }
    sqlx::query("insert into audit_logs(aid,action) values($1,$2)")
        .bind(u.id)
        .bind(format!("VPS {} {} {:?}", f.action, id, f.uid))
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(Redirect::to("/admin/vps").into_response())
}
