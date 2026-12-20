use chrono::{DateTime, Utc};
use serde::Deserialize;
use sqlx::{PgConnection, Row};

#[derive(Deserialize)]
pub struct Plan {
    pub price: i32,
    days: Option<i32>,
    slots: Option<i32>,
    afk_slots: Option<i32>,
    addon: Option<bool>,
    name: Option<String>,
    order: Option<String>,
}

#[derive(Debug, thiserror::Error)]
pub enum SettleError {
    #[error("Data pelunasan tidak cocok")]
    Mismatch,
    #[error("Penyimpanan pelunasan gagal")]
    Storage(#[from] sqlx::Error),
}

async fn notice(db: &mut PgConnection, uid: i32, message: &str) -> Result<(), SettleError> {
    sqlx::query("insert into notifications(uid,message) values($1,$2)")
        .bind(uid)
        .bind(message)
        .execute(db)
        .await?;
    Ok(())
}

pub async fn apply(
    db: &mut PgConnection,
    invoice: &str,
    uid: i32,
    kind: &str,
    method: &str,
    plan: &Plan,
    paid: DateTime<Utc>,
) -> Result<(), SettleError> {
    match kind {
        "topup" => {
            let label = if method == "qris_v2" {
                "QRIS".into()
            } else {
                format!(
                    "VA {}",
                    method
                        .strip_prefix("va_")
                        .ok_or(SettleError::Mismatch)?
                        .to_ascii_uppercase()
                )
            };
            sqlx::query(
                "with changed as (update users set balance=balance+$2::int where id=$1 returning balance)
                 insert into wallet_entries(id,uid,kind,amount,balance_after,invoice,note)
                 select gen_random_uuid(),$1,'topup',$2::int,balance,$3::text::uuid,$4 from changed",
            )
            .bind(uid).bind(plan.price).bind(invoice).bind(format!("Top up {label}"))
            .execute(db).await?;
            Ok(())
        }
        "package" => grant(db, uid, plan, paid).await,
        "cloud_account" => cloud(db, invoice, uid, plan).await,
        "vps" => vps(db, invoice, uid, plan).await,
        _ => Err(SettleError::Mismatch),
    }
}

pub async fn grant(
    db: &mut PgConnection,
    uid: i32,
    plan: &Plan,
    paid: DateTime<Utc>,
) -> Result<(), SettleError> {
    let (Some(name), Some(days), Some(slots)) = (&plan.name, plan.days, plan.slots) else {
        return Err(SettleError::Mismatch);
    };
    if days <= 0 || slots <= 0 {
        return Err(SettleError::Mismatch);
    }
    let message = if plan.addon == Some(true) {
        sqlx::query("insert into subscription_sessions(uid,expires,slots) values($1,$2+$3::int*interval '24 hours',$4)")
            .bind(uid).bind(paid).bind(days).bind(slots).execute(&mut *db).await?;
        format!("Slot tambahan {name} tercatat sesuai ketentuan invoice lama.")
    } else {
        sqlx::query("select id from users where id=$1 for update")
            .bind(uid)
            .fetch_one(&mut *db)
            .await?;
        sqlx::query(
            "insert into rental_periods(uid,starts,ends,slots,name,afk_slots)
             select uid,'-infinity',expires,slots,name,afk_slots from subscriptions s
             where uid=$1 and expires>$2 and not exists(select 1 from rental_periods where uid=s.uid and ends=s.expires)
             on conflict do nothing",
        ).bind(uid).bind(paid).execute(&mut *db).await?;
        sqlx::query(
            "with renewed as (
               insert into subscriptions(uid,expires,slots,name,afk_slots) values($1,$2+$3::int*interval '24 hours',$4,$5,$6)
               on conflict(uid) do update set expires=greatest(subscriptions.expires,$2)+$3::int*interval '24 hours',
                 slots=$4,name=$5,afk_slots=$6 returning *
             ) insert into rental_periods(uid,starts,ends,slots,name,afk_slots)
             select uid,expires-$3::int*interval '24 hours',expires,slots,name,afk_slots from renewed",
        ).bind(uid).bind(paid).bind(days).bind(slots).bind(name).bind(plan.afk_slots.unwrap_or(1))
         .execute(&mut *db).await?;
        format!("Paket {name}: {days} hari ditambahkan, {slots} slot selama periode tersebut.")
    };
    notice(db, uid, &message).await
}

async fn cloud(
    db: &mut PgConnection,
    invoice: &str,
    uid: i32,
    plan: &Plan,
) -> Result<(), SettleError> {
    let order = plan.order.as_deref().ok_or(SettleError::Mismatch)?;
    let row = sqlx::query(
        "select status,product from account_orders
         where invoice=$1::text::uuid and uid=$2 and id::text=$3 and price=$4 and payment='qris' for update",
    ).bind(invoice).bind(uid).bind(order).bind(plan.price).fetch_optional(&mut *db).await?
        .ok_or(SettleError::Mismatch)?;
    if row.try_get::<String, _>("status")? != "pending" {
        return Ok(());
    }
    let product = row.try_get::<i32, _>("product")?;
    let stock = sqlx::query(
        "update account_stock set order_id=$2::text::uuid
         where id=(select id from account_stock where product=$1 and order_id is null order by created,id for update limit 1)",
    ).bind(product).bind(order).execute(&mut *db).await?;
    if stock.rows_affected() == 1 {
        sqlx::query("update account_orders set status='delivered',delivered_at=now() where id=$1::text::uuid")
            .bind(order).execute(&mut *db).await?;
        notice(
            db,
            uid,
            "Akun cloud siap. Buka Akun Saya untuk melihat akses.",
        )
        .await
    } else {
        sqlx::query(
            "with changed as (update users set balance=balance+$2::int where id=$1 returning balance)
             insert into wallet_entries(id,uid,kind,amount,balance_after,account_order,note)
             select gen_random_uuid(),$1,'account_refund',$2::int,balance,$3::text::uuid,'Pengembalian akun cloud' from changed",
        ).bind(uid).bind(plan.price).bind(order).execute(&mut *db).await?;
        sqlx::query("update account_orders set status='refunded' where id=$1::text::uuid")
            .bind(order)
            .execute(&mut *db)
            .await?;
        notice(db, uid, "Stok akun habis. Dana dikembalikan ke saldo.").await
    }
}

async fn vps(
    db: &mut PgConnection,
    invoice: &str,
    uid: i32,
    plan: &Plan,
) -> Result<(), SettleError> {
    let order = plan.order.as_deref().ok_or(SettleError::Mismatch)?;
    // Checkout locks the policy before it inserts orders. Use the same order of locks.
    sqlx::query("select id from vps_policy for update")
        .fetch_one(&mut *db)
        .await?;
    let (status, quota, review) = sqlx::query_as::<_, (String, bool, bool)>(
        "with usage as (
            select account,
              count(*) filter(where status not in ('deleted','refunded','cancelled')) n,
              sum(cost) spend,count(*) filter(where created>now()-interval '1 hour') recent
            from vps_orders where status not in ('cancelled','pending')
              and (created>=date_trunc('month',now()) or created>=now()-interval '1 hour'
                   or status not in ('deleted','refunded')) group by account
         )
         select o.status,
            coalesce(l.paused or a.status<>'active'
              or (select count(*) from vps_orders where uid=o.uid and status not in ('pending','deleted','refunded','cancelled'))>=l.per_user
              or coalesce(u.n,0)>=a.max_instances
              or coalesce(u.spend,0)+o.cost>a.budget
              or coalesce((select sum(spend) from usage),0)+o.cost>l.budget
              or coalesce((select sum(recent) from usage),0)>=l.hourly, true),
            coalesce(p.ram_mb>=16384 and l.review and not exists(
              select 1 from vps_orders prev join vps_plans pp on prev.plan=pp.id
              where prev.uid=o.uid and pp.ram_mb>=16384 and prev.status='active'), true)
         from vps_orders o join provider_accounts a on a.id=o.account
         join vps_plans p on p.id=o.plan cross join vps_policy l left join usage u on u.account=o.account
         where o.invoice=$1::text::uuid and o.uid=$2 and o.id::text=$3 and o.price=$4 and o.source='qris'
         for update of o",
    ).bind(invoice).bind(uid).bind(order).bind(plan.price).fetch_optional(&mut *db).await?
        .ok_or(SettleError::Mismatch)?;
    let (next, event) = match (status.as_str(), quota, review) {
        ("pending", true, _) => ("review", "Pembayaran diterima, menunggu tinjauan kuota"),
        ("pending", _, true) => ("review", "Menunggu tinjauan"),
        ("pending" | "review", _, _) => ("paid", "Siap diproses"),
        _ => return Err(SettleError::Mismatch),
    };
    sqlx::query("update vps_orders set status=$2 where id=$1::text::uuid")
        .bind(order)
        .bind(next)
        .execute(&mut *db)
        .await?;
    if next == "paid" {
        sqlx::query("insert into jobs(kind,target) values('create',$1) on conflict do nothing")
            .bind(order)
            .execute(&mut *db)
            .await?;
    }
    sqlx::query("insert into vps_events(order_id,event) values($1::text::uuid,$2)")
        .bind(order)
        .bind(event)
        .execute(db)
        .await?;
    Ok(())
}
