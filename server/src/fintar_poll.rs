use crate::{
    fintar_client::{Fintar, ProviderError, RemoteInvoice, Status},
    settlement::{self, Plan, SettleError},
};
use chrono::{Duration, Utc};
use sqlx::{PgPool, Row};

#[derive(Debug, thiserror::Error)]
enum PollError {
    #[error("Data invoice tidak cocok")]
    Mismatch,
    #[error("Penyimpanan rekonsiliasi gagal")]
    Storage(#[from] sqlx::Error),
    #[error("Pelunasan gagal")]
    Settlement(#[from] SettleError),
    #[error("Konfirmasi Fintar gagal")]
    Provider(ProviderError),
}

const CLAIM: &str = "
    update invoices set payment_poll_attempt_at=now()
    where id in (
      select id from invoices
      where gateway='fintar' and livemode=$1 and provider is not null and status<>'PAID'
        and (
          webhook_due is not null or status in ('CREATING','UNKNOWN','PENDING')
          or (status in ('EXPIRED','FAILED')
              and (payment_poll_verified_at is null
                or (payment_poll_verified_at <= coalesce(expires,created+interval '15 minutes') + interval '10 minutes'
                    and now()>expires+interval '10 minutes')))
        )
        and (webhook_due is not null or created <= now() - interval '5 seconds')
        and (payment_poll_attempt_at is null or payment_poll_attempt_at <= now() -
          case when webhook_due is null and status='PENDING' and method like 'va%' and created<now()-interval '30 minutes'
               then interval '10 minutes' else interval '55 seconds' end)
      order by (webhook_due is not null) desc,payment_poll_attempt_at asc nulls first,created asc,id asc
      limit 20 for update skip locked
    ) returning id::text,provider,webhook_due";

pub async fn poll_once(pool: &PgPool, client: &Fintar, live: bool) -> Result<(), sqlx::Error> {
    let claimed = sqlx::query_as::<_, (String, String, Option<String>)>(CLAIM)
        .bind(live)
        .fetch_all(pool)
        .await?;
    for (id, reference, due) in claimed {
        let result = match client.read(&reference).await {
            Ok(remote) => reconcile(pool, &id, live, due.as_deref(), &remote).await,
            Err(e) => Err(PollError::Provider(e)),
        };
        if let Err(e) = result {
            if matches!(&e,PollError::Provider(error) if error.code=="verification_required") {
                sqlx::query("update portal_ops set verification=true")
                    .execute(pool)
                    .await?;
            }
            // Match the audit contract: leave the invoice eligible for another check.
            if let Some(event) = due {
                sqlx::query(
                    "update payment_webhooks set outcome='retry',checked_at=now()
                     where event=$1 and outcome in ('queued','retry')",
                )
                .bind(event)
                .execute(pool)
                .await?;
            }
            match e {
                PollError::Provider(e) => eprintln!(
                    "Invoice {id}: {} {}",
                    e.code,
                    e.request_id.as_deref().unwrap_or("-")
                ),
                e => eprintln!("Invoice {id}: {e}"),
            }
        }
    }
    Ok(())
}

fn verify(
    invoice: &sqlx::postgres::PgRow,
    id: &str,
    live: bool,
    plan: &Plan,
    remote: &RemoteInvoice,
) -> Result<Status, PollError> {
    let status = remote.status().ok_or(PollError::Mismatch)?;
    let method: String = invoice.try_get("method")?;
    let method = if method == "qris_v2" { "qris" } else { &method };
    let fee_bearer: String = invoice.try_get("fee_bearer")?;
    let total: Option<i32> = invoice.try_get("total")?;
    if remote.id != invoice.try_get::<String, _>("provider")?
        || remote.external_id != id
        || remote.currency != "IDR"
        || remote.livemode != live
        || remote
            .payment_method
            .as_deref()
            .is_some_and(|s| s != method)
        || remote.fee_bearer != fee_bearer
        || !(1..=10_000_000).contains(&plan.price)
        || ![remote.amount, remote.net, remote.fee]
            .into_iter()
            .all(|n| (0..=10_000_000).contains(&n))
        || remote.net + remote.fee != remote.amount
        || total.is_some_and(|n| n != remote.amount)
        || match fee_bearer.as_str() {
            "customer" => remote.net != plan.price,
            "merchant" => remote.amount != plan.price,
            _ => true,
        }
    {
        return Err(PollError::Mismatch);
    }
    Ok(status)
}

async fn reconcile(
    pool: &PgPool,
    id: &str,
    live: bool,
    due: Option<&str>,
    remote: &RemoteInvoice,
) -> Result<(), PollError> {
    let mut tx = pool.begin().await?;
    let invoice = sqlx::query(
        "select uid,kind,method,plan,status,provider,total,fee_bearer,webhook_due
         from invoices where id=$1::text::uuid and gateway='fintar' and livemode=$2 for update",
    )
    .bind(id)
    .bind(live)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(PollError::Mismatch)?;
    if invoice.try_get::<String, _>("status")? == "PAID" {
        return Ok(());
    }
    let sqlx::types::Json(plan): sqlx::types::Json<Plan> = invoice.try_get("plan")?;
    let status = verify(&invoice, id, live, &plan, remote)?;
    let paid = matches!(status, Status::Paid);
    if paid {
        let paid_at = remote
            .paid_at
            .filter(|date| *date <= Utc::now() + Duration::seconds(60))
            .ok_or(PollError::Mismatch)?;
        sqlx::query("insert into payments(tx,invoice,amount,paid) values($1,$2::text::uuid,$3,$4)")
            .bind(&remote.id)
            .bind(id)
            .bind(remote.amount)
            .bind(paid_at)
            .execute(&mut *tx)
            .await?;
        settlement::apply(
            &mut tx,
            id,
            invoice.try_get("uid")?,
            invoice.try_get("kind")?,
            invoice.try_get("method")?,
            &plan,
            paid_at,
        )
        .await?;
    }
    let queued: Option<String> = invoice.try_get("webhook_due")?;
    if let Some(event) = queued.as_deref().filter(|e| paid || Some(*e) == due) {
        sqlx::query("update payment_webhooks set outcome=$2,checked_at=now() where event=$1")
            .bind(event)
            .bind(if paid { "paid" } else { "checked" })
            .execute(&mut *tx)
            .await?;
    }
    sqlx::query(
        "update invoices set status=$2,total=$3,expires=$4,payment=coalesce(payment,$8),
           payment_poll_verified_at=case when webhook_due is not null and $2 in ('FAILED','EXPIRED') then null else now() end,
           webhook_due=case when $2='PAID' or webhook_due=$7 then null else webhook_due end,
           fee=$5,net=$6 where id=$1::text::uuid",
    ).bind(id).bind(status.as_str()).bind(remote.amount).bind(remote.expires_at)
     .bind(remote.fee).bind(remote.net).bind(due).bind(crate::checkout::instrument(remote)).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(())
}
