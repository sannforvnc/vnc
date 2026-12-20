use sqlx::PgPool;
use std::{collections::HashSet, time::Duration};
use tokio::{process::Command, time::timeout};

pub async fn reconcile(pool: &PgPool) -> Result<u64, ()> {
    // Snapshot candidate rows before looking at Docker. Never close a remote session,
    // a restarted instance, or an instance created during enumeration.
    let rows=sqlx::query_as::<_,(String,chrono::DateTime<chrono::Utc>)>(
 "select id::text,coalesce(started,created) from emulator_instances where ended is null and region_id is null and coalesce(started,created)<now()-interval '90 seconds'").fetch_all(pool).await.map_err(|_|())?;
    if rows.is_empty() {
        return Ok(0);
    }
    let out = timeout(
        Duration::from_secs(6),
        Command::new("docker")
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
        n+=sqlx::query("with closed as (update emulator_instances set ended=now(),state='Error',recover=false where id=$1::text::uuid and ended is null and region_id is null and coalesce(started,created)=$2 returning uid) insert into notifications(uid,message) select uid,'Emulator berhenti. Slot sudah tersedia kembali.' from closed").bind(id).bind(start).execute(pool).await.map_err(|_|())?.rows_affected();
    }
    Ok(n)
}
