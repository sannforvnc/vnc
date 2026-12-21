use axum::{
    Json, Router,
    body::Bytes,
    extract::{DefaultBodyLimit, State},
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
    routing::post,
};
use hmac::{Hmac, Mac};
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::Sha256;
use sqlx::PgPool;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Clone)]
struct Webhook {
    pool: PgPool,
    live: bool,
    secret: std::sync::Arc<str>,
}

pub fn routes(pool: PgPool, live: bool, secret: String) -> Router {
    Router::new()
        .route("/api/fintar/webhook", post(webhook))
        .layer(DefaultBodyLimit::max(100 * 1024))
        .with_state(Webhook {
            pool,
            live,
            secret: secret.into(),
        })
}

fn authenticate(raw: &[u8], header: &str, secret: &str, now: u64) -> bool {
    let parts = || header.split(',').map(str::trim);
    let mut stamps = parts().filter_map(|part| {
        part.strip_prefix("t=")
            .filter(|v| (1..=12).contains(&v.len()) && v.bytes().all(|b| b.is_ascii_digit()))
    });
    let Some(timestamp) = stamps.next() else {
        return false;
    };
    let Ok(seconds) = timestamp.parse::<u64>() else {
        return false;
    };
    if stamps.next().is_some() || now.abs_diff(seconds) > 300 {
        return false;
    }
    let Ok(mut mac) = Hmac::<Sha256>::new_from_slice(secret.as_bytes()) else {
        return false;
    };
    mac.update(timestamp.as_bytes());
    mac.update(b".");
    mac.update(raw);
    parts()
        .filter_map(|part| part.strip_prefix("v1="))
        .any(|part| {
            let mut candidate = [0u8; 32];
            hex::decode_to_slice(part, &mut candidate).is_ok()
                && mac.clone().verify_slice(&candidate).is_ok()
        })
}

#[derive(Deserialize)]
struct Event {
    id: String,
    #[serde(rename = "type")]
    kind: String,
    livemode: bool,
    #[serde(default)]
    data: Value,
}

fn prefixed_id(value: &str, prefix: &str, max: usize) -> bool {
    value.strip_prefix(prefix).is_some_and(|part| {
        (1..=max).contains(&part.len())
            && part
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    })
}

fn invoice_id(id: &str) -> bool {
    id.len() == 36
        && id.bytes().enumerate().all(|(i, b)| match i {
            8 | 13 | 18 | 23 => b == b'-',
            _ => b.is_ascii_hexdigit(),
        })
}

impl Event {
    fn valid(&self, event_id: &str) -> bool {
        self.id == event_id
            && prefixed_id(&self.id, "evt_", 128)
            && self.kind.len() <= 80
            && self
                .kind
                .as_bytes()
                .first()
                .is_some_and(u8::is_ascii_alphabetic)
            && self
                .kind
                .bytes()
                .all(|b| b.is_ascii_alphabetic() || b"_.-".contains(&b))
    }

    fn relevant(&self) -> bool {
        matches!(
            self.kind.as_str(),
            "payment.paid" | "payment.expired" | "payment.failed"
        )
    }

    fn references(&self) -> Option<(&str, &str)> {
        let id = self.data.get("external_id")?.as_str()?;
        let provider = self.data.get("payment_request_id")?.as_str()?;
        (self.relevant() && invoice_id(id) && prefixed_id(provider, "payreq_", 150))
            .then_some((id, provider))
    }
}

fn error(status: StatusCode, message: &str) -> Response {
    (status, Json(json!({"error": message}))).into_response()
}

async fn webhook(State(state): State<Webhook>, headers: HeaderMap, raw: Bytes) -> Response {
    let content_type = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok());
    let encoding = headers
        .get(header::CONTENT_ENCODING)
        .and_then(|v| v.to_str().ok());
    if !content_type.is_some_and(|v| {
        v.split(';')
            .next()
            .is_some_and(|kind| kind.trim().eq_ignore_ascii_case("application/json"))
    }) || (headers.contains_key(header::CONTENT_ENCODING)
        && !encoding.is_some_and(|v| v.eq_ignore_ascii_case("identity")))
    {
        return error(
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            "Gunakan JSON tanpa kompresi",
        );
    }
    let Ok(time) = SystemTime::now().duration_since(UNIX_EPOCH) else {
        return error(StatusCode::SERVICE_UNAVAILABLE, "Jam server belum siap");
    };
    if !headers
        .get("fintar-signature-v1")
        .and_then(|v| v.to_str().ok())
        .is_some_and(|sig| authenticate(&raw, sig, &state.secret, time.as_secs()))
    {
        return error(
            StatusCode::UNAUTHORIZED,
            "Tanda tangan atau waktu webhook tidak valid",
        );
    }
    let Ok(event) = serde_json::from_slice::<Event>(&raw) else {
        return error(StatusCode::BAD_REQUEST, "Webhook tidak valid");
    };
    if !headers
        .get("fintar-event-id")
        .and_then(|v| v.to_str().ok())
        .is_some_and(|id| event.valid(id))
    {
        return error(StatusCode::BAD_REQUEST, "Webhook tidak valid");
    }
    if event.livemode == state.live
        && let Err(problem) = queue(&state.pool, &event).await
    {
        let _=sqlx::query("insert into portal_alerts(kind) values('Webhook gagal') on conflict(kind) do update set pending=true").execute(&state.pool).await;
        let code = problem.as_database_error().and_then(|e| e.code());
        eprintln!(
            "Penyimpanan webhook Fintar gagal ({})",
            code.as_deref().unwrap_or("database")
        );
        return error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Webhook belum dapat disimpan",
        );
    }
    StatusCode::OK.into_response()
}

async fn queue(pool: &PgPool, event: &Event) -> Result<(), sqlx::Error> {
    let mut tx = pool.begin().await?;
    // Lock the invoice before writing the delivery, matching the reconciliation
    // worker's lock order. Persist only the fields used by the admin audit view.
    let invoice = if let Some((id, reference)) = event.references() {
        sqlx::query_as::<_, (String, Option<String>, Option<String>)>(
            "select id::text,status,webhook_due from invoices where gateway='fintar' and livemode=$1
             and id=$2::text::uuid and (provider=$3 or (provider is null and status in ('CREATING','UNKNOWN'))) for update",
        )
        .bind(event.livemode)
        .bind(id)
        .bind(reference)
        .fetch_optional(&mut *tx)
        .await?
    } else {
        None
    };
    let outcome = match &invoice {
        Some((_, Some(status), _)) if status == "PAID" => "paid",
        Some(_) => "queued",
        None if event.relevant() => "unmatched",
        None => "ignored",
    };
    let fresh = sqlx::query(
        "insert into payment_webhooks(event,invoice,event_type,livemode,outcome)
         values($1,$2::text::uuid,$3,$4,$5) on conflict do nothing",
    )
    .bind(&event.id)
    .bind(invoice.as_ref().map(|(id, _, _)| id))
    .bind(&event.kind)
    .bind(event.livemode)
    .bind(outcome)
    .execute(&mut *tx)
    .await?
    .rows_affected()
        == 1;
    if fresh
        && outcome == "queued"
        && let Some((id, _, due)) = invoice
    {
        if let Some(previous) = due {
            let paid_pending = event.kind != "payment.paid"
                && sqlx::query_scalar::<_, bool>(
                    "select exists(select 1 from payment_webhooks where event=$1 and event_type='payment.paid')",
                )
                .bind(&previous)
                .fetch_one(&mut *tx)
                .await?;
            sqlx::query("update payment_webhooks set outcome='superseded' where event=$1")
                .bind(if paid_pending { &event.id } else { &previous })
                .execute(&mut *tx)
                .await?;
            if paid_pending {
                return tx.commit().await;
            }
        }
        sqlx::query("update invoices set webhook_due=$2,payment_poll_attempt_at=null where id=$1::text::uuid")
            .bind(id)
            .bind(&event.id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserves_provider_timestamp_and_raw_bytes() {
        let secret = "webhook-fixture";
        let raw = b"{ \"id\": \"evt_example\" }\n";
        let mut mac = Hmac::<Sha256>::new_from_slice(secret.as_bytes()).unwrap();
        mac.update(b"0001000.");
        mac.update(raw);
        let signature = hex::encode(mac.finalize().into_bytes());
        let header = format!("t=0001000, v1={}, v1={signature}", "0".repeat(64));
        assert!(authenticate(raw, &header, secret, 1300));
        assert!(!authenticate(raw, &header, secret, 1301));
        assert!(!authenticate(raw, &header, secret, 699));
        assert!(!authenticate(&raw[..raw.len() - 1], &header, secret, 1000));
        assert!(!authenticate(
            raw,
            &format!("{header},t=1000"),
            secret,
            1000
        ));
    }
}
