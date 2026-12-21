use sqlx::PgPool;
use std::{collections::HashSet, time::Duration};
use tokio::{process::Command, time::timeout};

pub fn configured(region: &str) -> bool {
    !region.is_empty()
        && std::env::var("ZETA_WORKERS")
            .unwrap_or_default()
            .split(',')
            .any(|id| id == region)
}
pub fn worker(region: &str) -> Command {
    let mut c = Command::new("docker");
    if !region.is_empty() {
        if !configured(region) {
            return Command::new("/bin/false");
        }
        c.env("DOCKER_CONTEXT", format!("zeta-{region}"));
    }
    c
}
pub async fn reconcile(pool: &PgPool) -> Result<u64, ()> {
    let mut count = 0;
    let mut failed = false;
    for region in sqlx::query_scalar::<_, String>(
        "select distinct coalesce(region_id::text,'') from emulator_instances where ended is null",
    )
    .fetch_all(pool)
    .await
    .map_err(|_| ())?
    {
        if !region.is_empty() && !configured(&region) {
            continue;
        }
        match reconcile_worker(pool, &region).await {
            Ok(n) => count += n,
            Err(_) => failed = true,
        }
    }
    if failed { Err(()) } else { Ok(count) }
}
async fn reconcile_worker(pool: &PgPool, region: &str) -> Result<u64, ()> {
    // Snapshot candidate rows before looking at Docker. Never close a remote session,
    // a restarted instance, or an instance created during enumeration.
    let rows=sqlx::query_as::<_,(String,chrono::DateTime<chrono::Utc>)>(
 "select id::text,coalesce(started,created) from emulator_instances where ended is null and coalesce(region_id::text,'')=$1 and coalesce(started,created)<now()-interval '90 seconds'").bind(region).fetch_all(pool).await.map_err(|_|())?;
    if rows.is_empty() {
        return Ok(0);
    }
    let out = timeout(
        Duration::from_secs(6),
        worker(region)
            .args(["ps", "--format", "{{.Names}}"])
            .kill_on_drop(true)
            .output(),
    )
    .await
    .map_err(|_| ())?
    .map_err(|_| ())?;
    if !out.status.success() {
        return Err(());
    }
    let active: HashSet<_> = std::str::from_utf8(&out.stdout)
        .map_err(|_| ())?
        .lines()
        .collect();
    let mut n = 0;
    for (id, start) in rows {
        if active.contains(format!("zeta-{id}").as_str()) {
            continue;
        }
        n+=sqlx::query("with closed as (update emulator_instances set ended=now(),state='Error',recover=false where id=$1::text::uuid and ended is null and coalesce(region_id::text,'')=$3 and coalesce(started,created)=$2 returning uid) insert into notifications(uid,message) select uid,'Emulator berhenti. Slot sudah tersedia kembali.' from closed").bind(id).bind(start).bind(region).execute(pool).await.map_err(|_|())?.rows_affected();
    }
    Ok(n)
}
