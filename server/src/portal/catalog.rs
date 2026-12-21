use super::*;
use axum::{body::Bytes, extract::Query};

pub(super) async fn panel(
    State(app): State<App>,
    Extension(user): Extension<User>,
) -> Result<Markup> {
    admin::only(&user)?;
    let games = sqlx::query_as::<_, (i32, String, bool)>(
        "select id,name,active from games where owner is null order by id desc",
    )
    .fetch_all(&app.db)
    .await?;
    let sessions=sqlx::query_as::<_,(String,String,String)>("select id::text,coalesce(uid::text,'Admin'),state from emulator_instances where ended is null order by created desc limit 100").fetch_all(&app.db).await?;
    let regions = sqlx::query_as::<_, (String, String, i32, bool)>(
        "select id::text,name,max_instances,draining from emulator_regions order by name",
    )
    .fetch_all(&app.db)
    .await?;
    Ok(page(
        "Operasional",
        html! {
                   a href="/admin"{"← Ringkasan"}h1{"Katalog dan sesi"}
                   form.card #upload method="post" enctype="multipart/form-data"{
                       label{"Nama game" input required name="title" maxlength="80";}
                       label{"JAR · maksimal 10 MiB" input required type="file" name="jar" accept=".jar";}
                       label{input type="checkbox" name="online";" Izinkan jaringan game terbatas"}button{"Terbitkan"} output role="status"{}
                   }
                   @for (id,name,active) in games{
                       form.card.row method="post"{strong{(name)}input type="hidden" name="id" value=(id);
                       button name="active" value=(!active){(if active{"Sembunyikan"}else{"Terbitkan"})}}
                   }
                   h2{"Region"}p.card{"Utama · lokal"}
                   form.card method="post" action="/admin/region"{label{"Nama region" input required name="name" maxlength="60";}label{"Jumlah sesi maksimum" input name="capacity" type="number" min="1" max="100" required;}button{"Tambah region"}}
        @for (id,name,capacity,draining) in regions{form.card method="post" action="/admin/region"{h2{(name)}
        code{(format!("zeta-{id}"))}p{(capacity)" sesi · "(if slots::configured(&id){"Dikonfigurasi"}else{"Menunggu konfigurasi worker"})}
        input type="hidden" name="id" value=(id);button name="draining" value=(!draining){(if draining{"Buka region"}else{"Jeda sesi baru"})}}}
                   h2{"Sesi berjalan"}
                   @for (id,uid,state) in sessions{p.card{"Pelanggan "(uid)" · "(state)code{(id)}}}
               },
    ))
}
#[derive(Deserialize)]
pub(super) struct Title {
    title: String,
    #[serde(default)]
    online: bool,
}
pub(super) async fn upload(
    State(app): State<App>,
    Extension(user): Extension<User>,
    Query(data): Query<Title>,
    jar: Bytes,
) -> Result {
    admin::only(&user)?;
    let name = data.title.trim();
    if name.is_empty()
        || name.chars().count() > 80
        || !jar.starts_with(b"PK\x03\x04")
        || !jar
            .windows(20)
            .any(|s| s.eq_ignore_ascii_case(b"META-INF/MANIFEST.MF"))
    {
        return Err(Error(400, "Periksa nama dan berkas JAR."));
    }
    let mut tx = app.db.begin().await?;
    let id: i32 =
        sqlx::query_scalar("insert into games(name,needs_network) values($1,$2) returning id")
            .bind(name)
            .bind(data.online)
            .fetch_one(&mut *tx)
            .await?;
    let version: i32 = sqlx::query_scalar(
        "insert into game_versions(game,sha,bytes) values($1,$2,$3) returning id",
    )
    .bind(id)
    .bind(hex::encode(Sha256::digest(&jar)))
    .bind(jar.len() as i32)
    .fetch_one(&mut *tx)
    .await?;
    sqlx::query("insert into game_files(version,jar) values($1,$2)")
        .bind(version)
        .bind(&jar[..])
        .execute(&mut *tx)
        .await?;
    sqlx::query("update games set current_id=$1 where id=$2")
        .bind(version)
        .bind(id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("insert into audit_logs(aid,action) values($1,$2)")
        .bind(user.id)
        .bind(format!("upload #{id}"))
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::CREATED.into_response())
}
#[derive(Deserialize)]
pub(super) struct Visibility {
    id: i32,
    active: bool,
}
pub(super) async fn toggle(
    State(app): State<App>,
    Extension(user): Extension<User>,
    Form(data): Form<Visibility>,
) -> Result {
    admin::only(&user)?;
    if sqlx::query("with changed as(update games set active=$1 where id=$2 and owner is null returning id) insert into audit_logs(aid,action) select $3,$4 from changed").bind(data.active).bind(data.id).bind(user.id).bind(format!("game #{} active={}",data.id,data.active)).execute(&app.db).await?.rows_affected()==0{return Err(Error(404,"Game tidak ditemukan"))}
    Ok(Redirect::to("/admin/katalog").into_response())
}

#[derive(Deserialize)]
pub(super) struct Region {
    id: Option<String>,
    name: Option<String>,
    capacity: Option<i32>,
    draining: Option<bool>,
}
pub(super) async fn region(
    State(app): State<App>,
    Extension(u): Extension<User>,
    Form(f): Form<Region>,
) -> Result {
    admin::only(&u)?;
    let mut tx = app.db.begin().await?;
    let id=if let (Some(id),Some(draining))=(f.id,f.draining){
 sqlx::query_scalar::<_,String>("update emulator_regions set draining=$2 where id::text=$1 returning id::text").bind(id).bind(draining).fetch_optional(&mut *tx).await?
 }else{
 let name=f.name.unwrap_or_default();
 if name.trim().is_empty()||name.chars().count()>60||!f.capacity.is_some_and(|n|(1..=100).contains(&n)){return Err(Error(400,"Periksa nama dan kapasitas."))}
 sqlx::query_scalar::<_,String>("insert into emulator_regions(id,name,max_instances) values(gen_random_uuid(),$1,$2) on conflict do nothing returning id::text").bind(name.trim()).bind(f.capacity).fetch_optional(&mut *tx).await?
 }.ok_or(Error(409,"Periksa kembali region."))?;
    sqlx::query("insert into audit_logs(aid,action) values($1,$2)")
        .bind(u.id)
        .bind(format!("Region {id} drain {:?}", f.draining))
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(Redirect::to("/admin/katalog").into_response())
}
