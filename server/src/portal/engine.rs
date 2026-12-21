// Only the isolated portal owns local containers. The live player uses the existing
// session manager until all workers are migrated.
use super::*;
use axum::{
    Json,
    extract::ws::{Message, WebSocketUpgrade},
};
use serde_json::{Value, json};
use std::process::Stdio;
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    process::Command,
    time::{sleep, timeout},
};

const FAILED: Error = Error(503, "Emulator belum siap. Periksa layanan Docker.");
fn key(id: &str) -> Result<String> {
    use base64::{Engine, engine::general_purpose::STANDARD};
    use hmac::{Hmac, Mac};
    let secret = env::var("PLAYER_SECRET").map_err(|_| FAILED)?;
    if secret.len() < 32 {
        return Err(FAILED);
    }
    let mut mac = Hmac::<Sha256>::new_from_slice(secret.as_bytes()).map_err(|_| FAILED)?;
    mac.update(id.as_bytes());
    Ok(STANDARD.encode(mac.finalize().into_bytes())[..8].into())
}
#[derive(Deserialize)]
pub(super) struct Launch {
    game: i32,
    #[serde(default)]
    region: String,
    profile: String,
}
#[derive(Deserialize)]
pub(super) struct Session {
    id: String,
}
fn docker(region: &str) -> Command {
    let mut cmd = crate::slots::worker(region);
    cmd.kill_on_drop(true)
        .stderr(Stdio::null())
        .stdout(Stdio::null());
    cmd
}
async fn remove(
    db: &PgPool,
    id: &str,
    started: Option<Option<chrono::DateTime<chrono::Utc>>>,
    sweep: bool,
) -> Result<bool> {
    let mut tx = db.begin().await?;
    let locked=sqlx::query_scalar::<_,String>("select coalesce(region_id::text,'') from emulator_instances where id::text=$1 and ended is null and (not $2 or coalesce(started,created) is not distinct from $3::timestamptz) for update").bind(id).bind(started.is_some()).bind(started.flatten()).fetch_optional(&mut *tx).await?;
    let Some(region) = locked else {
        return Ok(false);
    };
    if sweep {
        // Renewal and suspension changes must be checked after acquiring the
        // instance lock. Otherwise an older sweep can stop a renewed session.
        let uid = sqlx::query_scalar::<_, i32>("select u.id from users u join emulator_instances i on i.uid=u.id where i.id::text=$1 for update of u")
            .bind(id).fetch_optional(&mut *tx).await?;
        let Some(uid) = uid else { return Ok(false) };
        sqlx::query("select uid from subscriptions where uid=$1 for update")
            .bind(uid)
            .fetch_optional(&mut *tx)
            .await?;
        let stale:bool=sqlx::query_scalar("select exists(select 1 from emulator_instances i join users u on u.id=i.uid where i.id::text=$1 and i.ended is null and i.created_by_admin is null and (u.suspended or (i.state='Starting' and coalesce(i.started,i.created)<now()-interval '90 seconds') or not exists(select 1 from current_rental r where r.uid=i.uid and r.expires>now())))").bind(id).fetch_one(&mut *tx).await?;
        if !stale {
            return Ok(false);
        }
    }
    let name = format!("zeta-{id}");
    let removed = timeout(
        Duration::from_secs(10),
        docker(&region).args(["rm", "-f", &name]).status(),
    )
    .await;
    if !matches!(removed,Ok(Ok(s)) if s.success()) {
        let found = timeout(
            Duration::from_secs(5),
            docker(&region)
                .args(["ps", "-aq", "--filter", &format!("name=^/{name}$")])
                .stdout(Stdio::piped())
                .output(),
        )
        .await;
        if !matches!(found,Ok(Ok(out)) if out.status.success() && out.stdout.is_empty()) {
            return Err(FAILED);
        }
    }
    sqlx::query("update emulator_instances set state='Stopped',ended=now() where id::text=$1 and ended is null").bind(id).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(true)
}
pub(super) async fn sweep(db: &PgPool) {
    let ids=sqlx::query_as::<_,(String,Option<chrono::DateTime<chrono::Utc>>)>("select i.id::text,coalesce(i.started,i.created) from emulator_instances i join users u on i.uid=u.id where ended is null and created_by_admin is null and (u.suspended or (state='Starting' and coalesce(i.started,i.created)<now()-interval '90 seconds') or not exists(select 1 from current_rental where uid=u.id and expires>now()))").fetch_all(db).await;
    if let Ok(ids) = ids {
        for (id, started) in ids {
            let _ = remove(db, &id, Some(started), true).await;
        }
    }
}
pub(super) async fn start(
    State(app): State<App>,
    Extension(user): Extension<User>,
    Json(data): Json<Launch>,
) -> Result {
    let uid = customer(&user)?;
    let mut tx = app.db.begin().await?;
    sqlx::query("select pg_advisory_xact_lock(8123)")
        .execute(&mut *tx)
        .await?;
    let free:bool=sqlx::query_scalar("select exists(select 1 from current_rental r join users u on u.id=r.uid where uid=$1 and not suspended and email_verified_at is not null and r.expires>now() and r.slots+coalesce((select sum(slots) from subscription_sessions where uid=$1 and expires>now()),0)>(select count(*) from emulator_instances where uid=$1 and ended is null and created_by_admin is null))").bind(uid).fetch_one(&mut *tx).await?;
    if !free {
        return Err(Error(
            409,
            "Periksa masa aktif paket dan ketersediaan slot.",
        ));
    }
    let region = data.region;
    capacity(&mut tx, &region).await?;
    let (id,w,h,jar)=sqlx::query_as::<_,(String,i32,i32,Vec<u8>)>("with booked as (insert into emulator_instances(id,uid,version,profile,width,height,state,region_id) select gen_random_uuid(),$1,g.current_id,p.name,p.width,p.height,'Starting',nullif($4,'')::uuid from games g join game_files f on f.version=g.current_id cross join emulator_profiles p where g.active and (g.owner is null or g.owner=$1) and g.id=$2 and p.name=$3 and p.width between 96 and 640 and p.height between 96 and 800 and length(f.jar) between 1 and 10485760 returning *) select id::text,width,height,jar from booked join game_files using(version)").bind(uid).bind(data.game).bind(data.profile).bind(&region).fetch_optional(&mut *tx).await?.ok_or(Error(422,"Game tidak tersedia atau membutuhkan jaringan."))?;
    let online=sqlx::query_scalar::<_,bool>("select g.needs_network and g.owner is null from games g join game_versions v on g.id=v.game join emulator_instances i on i.version=v.id where i.id::text=$1").bind(&id).fetch_one(&mut *tx).await?;
    let net = network(&region, online).await?;
    let password = key(&id)?;
    tx.commit().await?;
    launch(app, id, w, h, jar, password, (region, net)).await
}

pub(super) async fn restart(
    State(app): State<App>,
    Extension(user): Extension<User>,
    Json(data): Json<Session>,
) -> Result {
    let uid = customer(&user)?;
    let mut tx = app.db.begin().await?;
    sqlx::query("select pg_advisory_xact_lock(8123)")
        .execute(&mut *tx)
        .await?;
    let free:bool=sqlx::query_scalar("select exists(select 1 from current_rental r join users u on u.id=r.uid where uid=$1 and not suspended and email_verified_at is not null and r.expires>now() and r.slots+coalesce((select sum(slots) from subscription_sessions where uid=$1 and expires>now()),0)>(select count(*) from emulator_instances where uid=$1 and ended is null and created_by_admin is null))").bind(uid).fetch_one(&mut *tx).await?;
    if !free {
        return Err(Error(
            409,
            "Periksa masa aktif paket dan ketersediaan slot.",
        ));
    }
    let (id,w,h,jar,region)=sqlx::query_as::<_,(String,i32,i32,Vec<u8>,String)>("select i.id::text,i.width,i.height,f.jar,coalesce(i.region_id::text,'') from emulator_instances i join game_versions v on v.id=i.version join games g on g.id=v.game join game_files f on f.version=v.id where i.id::text=$1 and i.uid=$2 and i.ended is not null and i.created_by_admin is null and g.active and (g.owner is null or g.owner=$2) and i.width between 96 and 640 and i.height between 96 and 800 and length(f.jar) between 1 and 10485760 for update of i").bind(&data.id).bind(uid).fetch_optional(&mut *tx).await?.ok_or(Error(409,"Sesi tidak tersedia untuk dimulai kembali."))?;
    capacity(&mut tx, &region).await?;
    let volume = format!("zeta-{id}");
    if !matches!(timeout(Duration::from_secs(5),docker(&region).args(["volume","inspect",&volume]).status()).await,Ok(Ok(status)) if status.success())
    {
        return Err(Error(
            503,
            "Data sesi belum dapat dipastikan. Periksa volume sebelum mencoba lagi.",
        ));
    }
    let existing = timeout(
        Duration::from_secs(5),
        docker(&region)
            .args(["ps", "-aq", "--filter", &format!("name=^/{volume}$")])
            .stdout(Stdio::piped())
            .output(),
    )
    .await;
    if !matches!(existing,Ok(Ok(out)) if out.status.success() && out.stdout.is_empty()) {
        return Err(Error(
            409,
            "Kontainer sesi masih ada atau Docker tidak dapat diperiksa.",
        ));
    }
    let online=sqlx::query_scalar::<_,bool>("select g.needs_network and g.owner is null from games g join game_versions v on g.id=v.game join emulator_instances i on i.version=v.id where i.id::text=$1").bind(&id).fetch_one(&mut *tx).await?;
    let net = network(&region, online).await?;
    let password = key(&id)?;
    sqlx::query(
        "update emulator_instances set ended=null,started=now(),state='Starting' where id::text=$1",
    )
    .bind(&id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    launch(app, id, w, h, jar, password, (region, net)).await
}

async fn launch(
    app: App,
    id: String,
    w: i32,
    h: i32,
    jar: Vec<u8>,
    password: String,
    (region, net): (String, Vec<&'static str>),
) -> Result {
    // Complete startup or cleanup even if the browser disconnects.
    tokio::spawn(async move{
        let name=format!("zeta-{id}");
        let boot=async {
            // Separate creation from start: a slow image unpack must never launch
            // a game after the startup timeout has already released its slot.
            let created = docker(&region).args(["create","--pull=never","--rm","--init","-i","--name",&name]).args(net).args(["--user=12001:12001","--read-only","--cap-drop=ALL","--security-opt=no-new-privileges","--memory=512m","--cpus=1","--pids-limit=128","--tmpfs","/tmp:size=64m,mode=1777","--log-opt","max-size=5m","--log-opt","max-file=2","-v",&format!("{name}:/save"),"zetavnc",&w.to_string(),&h.to_string()]).status().await.map_err(|_| FAILED)?;
            if !created.success() { return Err(FAILED); }
            let mut child=docker(&region).args(["start","-ai",&name]).stdin(Stdio::piped()).spawn().map_err(|_|FAILED)?;
            let mut input=child.stdin.take().ok_or(FAILED)?;
            input.write_all(format!("{password}\n").as_bytes()).await.map_err(|_|FAILED)?;
            input.write_all(&jar).await.map_err(|_|FAILED)?;
            drop(input);
            loop{
                sleep(Duration::from_millis(500)).await;
                if child.try_wait().map_err(|_|FAILED)?.is_some(){return Err(FAILED)}
                if docker(&region).args(["exec",&name,"bash","-c","read -rt 2 banner </dev/tcp/127.0.0.1/5900 && [[ $banner == RFB* ]] && grep -qx java /proc/[0-9]*/comm"]).status().await.is_ok_and(|s|s.success()){break}
            }
            if sqlx::query("update emulator_instances set state='Online' where id::text=$1 and ended is null and state='Starting'").bind(&id).execute(&app.db).await?.rows_affected()!=1{return Err(FAILED)}
            tokio::spawn(async move{let _=child.wait().await;});
            Ok(())
        };
        match timeout(Duration::from_secs(60),boot).await{
            Ok(Ok(()))=>Ok(Json(json!({"id":id})).into_response()),
            _=>{let _=sqlx::query("insert into portal_alerts(kind) values('Sesi gagal dimulai') on conflict(kind) do update set pending=true").execute(&app.db).await;
            remove(&app.db,&id,None,false).await?;Err(FAILED)}
        }
    }).await.map_err(|_|FAILED)?
}
async fn owned(app: &App, uid: i32, id: &str) -> Result<()> {
    if !sqlx::query_scalar::<_,bool>("select exists(select 1 from emulator_instances i join current_rental r using(uid) join users u on u.id=i.uid where i.id::text=$1 and i.uid=$2 and not suspended and ended is null and state='Online' and r.expires>now())").bind(id).bind(uid).fetch_one(&app.db).await?{return Err(Error(404,"Sesi tidak aktif."))}
    Ok(())
}
pub(super) async fn stop(
    State(app): State<App>,
    Extension(user): Extension<User>,
    Json(data): Json<Session>,
) -> Result {
    let uid = customer(&user)?;
    let started = sqlx::query_scalar::<_, Option<chrono::DateTime<chrono::Utc>>>("select coalesce(i.started,i.created) from emulator_instances i join current_rental r using(uid) join users u on u.id=i.uid where i.id::text=$1 and i.uid=$2 and not suspended and i.ended is null and i.state='Online' and r.expires>now()").bind(&data.id).bind(uid).fetch_optional(&app.db).await?.ok_or(Error(404,"Sesi tidak aktif."))?;
    if !remove(&app.db, &data.id, Some(started), false).await? {
        return Err(Error(409, "Sesi sudah berubah. Muat ulang halaman."));
    }
    Ok(Json(json!({"ok":true})).into_response())
}
pub(super) async fn access(
    State(app): State<App>,
    Extension(user): Extension<User>,
    Json(data): Json<Session>,
) -> Result<Json<Value>> {
    owned(&app, customer(&user)?, &data.id).await?;
    Ok(Json(json!({"password":key(&data.id)?})))
}
pub(super) async fn stream(
    State(app): State<App>,
    Extension(user): Extension<User>,
    headers: HeaderMap,
    Path(id): Path<String>,
    ws: WebSocketUpgrade,
) -> Result {
    let uid = customer(&user)?;
    owned(&app, uid, &id).await?;
    let region=sqlx::query_scalar::<_,String>("select coalesce(region_id::text,'') from emulator_instances where id::text=$1 and uid=$2 and ended is null").bind(&id).bind(uid).fetch_one(&app.db).await?;
    let token = digest(crate::sessions::cookie(&headers, "customer").ok_or(FAILED)?);
    let permit = app
        .viewers
        .clone()
        .try_acquire_owned()
        .map_err(|_| Error(429, "Pemutar sedang penuh."))?;
    Ok(ws.protocols(["binary"]).max_message_size(65536).on_upgrade(move|mut socket|async move{
        let _permit=permit;
        let Ok(mut proc)=docker(&region).args(["exec","-i",&format!("zeta-{id}"),"socat","-","TCP:127.0.0.1:5900"]).stdin(Stdio::piped()).stdout(Stdio::piped()).spawn() else{return};
        let (Some(mut input),Some(mut output))=(proc.stdin.take(),proc.stdout.take()) else{return};
        let mut buf=[0;32768];
        let mut tick=tokio::time::interval(Duration::from_secs(20));
        loop{
            tokio::select!{
                _=tick.tick()=>{
                    if owned(&app,uid,&id).await.is_err() || !matches!(sqlx::query_scalar::<_,bool>("select exists(select 1 from tokens where token=$1 and uid=$2 and expires>now() and (absolute_end is null or absolute_end>now()))").bind(&token).bind(uid).fetch_one(&app.db).await,Ok(true)){break}
                    if socket.send(Message::Ping(Default::default())).await.is_err(){break}
                }
                read=output.read(&mut buf)=>{
                    let Ok(n)=read else{break};
                    if n==0 || !matches!(timeout(Duration::from_secs(10),socket.send(Message::Binary(buf[..n].to_vec().into()))).await,Ok(Ok(()))){break}
                }
                msg=socket.recv()=>match msg{
                    Some(Ok(Message::Binary(bytes)))=>if !matches!(timeout(Duration::from_secs(10),input.write_all(&bytes)).await,Ok(Ok(()))){break},
                    Some(Ok(Message::Ping(_)|Message::Pong(_)))=>(),
                    _=>break,
                }
            }
        }
    }))
}

async fn capacity(tx: &mut sqlx::Transaction<'_, sqlx::Postgres>, region: &str) -> Result<()> {
    if region.is_empty() {
        return Ok(());
    }
    if !crate::slots::configured(region) || !sqlx::query_scalar::<_,bool>("select max_instances>(select count(*) from emulator_instances where region_id=r.id and ended is null) from emulator_regions r where id::text=$1 and not draining for update").bind(region).fetch_optional(&mut **tx).await?.unwrap_or(false){
 return Err(Error(409,"Region penuh atau tidak tersedia."))
 }
    Ok(())
}
async fn network(region: &str, online: bool) -> Result<Vec<&'static str>> {
    if !online {
        return Ok(vec!["--network=none"]);
    }
    let unavailable = Error(422, "Jaringan game belum terverifikasi di region ini.");
    if env::var("GAME_NETWORK").as_deref() != Ok("restricted") {
        return Err(unavailable);
    }
    // Each worker exposes its own systemd verification socket through a trusted SSH tunnel.
    let path = if region.is_empty() {
        "/run/zeta-egress.sock".into()
    } else {
        format!("/run/zeta-egress-{region}.sock")
    };
    let check = async {
        let mut sock = tokio::net::UnixStream::connect(path).await?;
        let mut buf = Vec::new();
        (&mut sock).take(4).read_to_end(&mut buf).await?;
        Ok::<_, std::io::Error>(buf)
    };
    if !matches!(timeout(Duration::from_secs(4),check).await,Ok(Ok(b)) if b==b"OK\n") {
        return Err(unavailable);
    }
    Ok(vec!["--network=zeta-game", "--dns=1.1.1.1"])
}
