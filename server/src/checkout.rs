use crate::fintar_client::{Fintar, RemoteInvoice};
use chrono::{Duration, Utc};
use serde_json::{Value, json};
use sqlx::{PgPool, Row};
use std::time::Instant;
use tokio::sync::Mutex;
use unicode_normalization::{UnicodeNormalization, char::is_combining_mark};

const CODES: [&str; 8] = [
    "qris",
    "va_bri",
    "va_bni",
    "va_mandiri",
    "va_permata",
    "va_cimb",
    "va_danamon",
    "va_maybank",
];
#[derive(Clone)]
pub struct Method {
    pub code: String,
    pub min: i32,
    pub max: i32,
}
impl Method {
    pub fn label(&self) -> String {
        self.code.replace("va_", "VA ").to_uppercase()
    }
    pub fn accepts(&self, n: i32) -> bool {
        (self.min..=self.max).contains(&n)
    }
}
#[derive(Default)]
pub struct Catalog(Mutex<Option<(Instant, Vec<Method>)>>);
impl Catalog {
    pub async fn list(&self, api: &Fintar, db: &PgPool) -> Vec<Method> {
        let mut cache = self.0.lock().await;
        if let Some((t, v)) = &*cache
            && t.elapsed().as_secs() < 300
        {
            return v.clone();
        }
        let data = match api.methods().await {
            Ok(data) => data,
            Err(e) => {
                if e.code == "verification_required" {
                    let _ = sqlx::query("update portal_ops set verification=true")
                        .execute(db)
                        .await;
                }
                return vec![];
            }
        };
        let mut list = vec![];
        for code in CODES {
            let qr = code == "qris";
            let row = match data["data"].as_array() {
                None => &Value::Null,
                Some(rows) => match rows.iter().find(|x| {
                    x["code"] == code && x["type"] == if qr { "qr" } else { "payment_code" }
                }) {
                    Some(x) => x,
                    None => continue,
                },
            };
            let min = row["min_amount"]
                .as_i64()
                .unwrap_or(if qr { 1000 } else { 10000 })
                .max(if qr { 1000 } else { 1 });
            let max = row["max_amount"].as_i64().unwrap_or(10000000).min(10000000);
            if min <= max {
                list.push(Method {
                    code: code.into(),
                    min: min as i32,
                    max: max as i32,
                })
            }
        }
        *cache = Some((Instant::now(), list.clone()));
        list
    }
}
pub fn today() -> String {
    (Utc::now() + Duration::hours(7)).format("%F").to_string()
}
fn bank_name(name: &str) -> String {
    let s: String = name
        .nfd()
        .filter(|c| !is_combining_mark(*c))
        .map(|c| if c.is_ascii_alphabetic() { c } else { ' ' })
        .collect();
    let s = s.split_whitespace().collect::<Vec<_>>().join(" ");
    if s.is_empty() {
        "Pelanggan ZetaVNC".into()
    } else {
        s.chars().take(30).collect::<String>().trim().into()
    }
}
pub async fn reserve(
    pool: &PgPool,
    uid: i32,
    method: &Method,
    amount: i32,
    bearer: &str,
    minutes: i32,
    live: bool,
) -> Result<String, sqlx::Error> {
    let mut tx = pool.begin().await?;
    let (name, email) = sqlx::query_as::<_, (String, String)>(
        "select name,email from users where id=$1 and not suspended for update",
    )
    .bind(uid)
    .fetch_one(&mut *tx)
    .await?;
    let code = &method.code;
    let qr = code == "qris";
    let stored = if qr { "qris_v2" } else { code };
    if let Some(id)=sqlx::query_scalar("select id::text from invoices where uid=$1 and method=$2 and kind='topup' and gateway='fintar' and livemode=$4 and (plan->>'price')::int=$3 and (status in ('CREATING','UNKNOWN') or (status='PENDING' and expires>now())) order by created desc limit 1").bind(uid).bind(stored).bind(amount).bind(live).fetch_optional(&mut *tx).await?{return Ok(id)}
    let id:String=sqlx::query_scalar("insert into invoices(id,uid,kind,gateway,method,livemode,fee_bearer,plan) values(gen_random_uuid(),$1,'topup','fintar',$2,$5,$3,$4) returning id::text").bind(uid).bind(stored).bind(bearer).bind(json!({"price":amount,"name":"Deposit saldo"})).bind(live).fetch_one(&mut *tx).await?;
    let customer = if qr {
        name.chars().take(120).collect()
    } else {
        bank_name(&name)
    };
    let mut body = json!({"external_id":id,"payment_methods":[code],"order_items":[{"name":"Deposit saldo","price":amount,"quantity":1}],"customer":{"name":customer,"email":email},"description":"Deposit saldo ZetaVNC","expires_in_minutes":if qr{60}else{minutes},"fee_bearer":bearer});
    if amount > 1000000 {
        body["delivery_date"] = json!(today());
        body["delivery_terms_shown"] = json!(true);
    }
    sqlx::query("insert into fintar_creates(invoice,body,minimum,maximum,retry_at) values($1::text::uuid,$2,$3,$4,now())").bind(&id).bind(body).bind(method.min).bind(method.max).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(id)
}
fn valid(r: &RemoteInvoice, id: &str, b: &Value, min: i32, max: i32, live: bool) -> bool {
    let price = &b["order_items"][0]["price"];
    r.id.strip_prefix("payreq_").is_some_and(|s| {
        !s.is_empty()
            && s.len() <= 150
            && s.bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"_-".contains(&c))
    }) && r.livemode == live
        && r.external_id == id
        && r.currency == "IDR"
        && r.status().is_some()
        && r.payment_method.as_deref() == b["payment_methods"][0].as_str()
        && (min..=max).contains(&r.amount)
        && r.fee >= 0
        && r.net >= 0
        && r.net.checked_add(r.fee) == Some(r.amount)
        && b["fee_bearer"] == r.fee_bearer
        && *price
            == if r.fee_bearer == "customer" {
                r.net
            } else {
                r.amount
            }
}
pub async fn issue(pool: &PgPool, api: &Fintar) -> Result<(), sqlx::Error> {
    for _ in 0..20 {
        if sqlx::query_scalar::<_, bool>("select verification from portal_ops")
            .fetch_one(pool)
            .await?
        {
            break;
        }
        let Some(row)=sqlx::query("update fintar_creates set attempts=attempts+1,retry_at=now()+interval '30 seconds' where invoice=(select invoice from fintar_creates join invoices on invoice=id where retry_at<=now() and gateway='fintar' and livemode=$1 and provider is null and status in ('UNKNOWN','CREATING') order by retry_at limit 1 for update of fintar_creates skip locked) returning invoice::text,body,minimum,maximum,attempts").bind(api.live()).fetch_optional(pool).await? else{break};
        let id: String = row.get(0);
        let body: Value = row.get(1);
        let attempts: i32 = row.get(4);
        let mut tx = pool.begin().await?;
        let (error, retry) = match api.create(&id, &body).await {
            Ok(r) if valid(&r, &id, &body, row.get(2), row.get(3), api.live()) => {
                let payment = instrument(&r);
                sqlx::query("update invoices set provider=$2,total=$3,fee=$4,net=$5,expires=$6,payment=$7,status='PENDING' where id=$1::text::uuid and provider is null").bind(&id).bind(r.id).bind(r.amount).bind(r.fee).bind(r.net).bind(r.expires_at).bind(payment).execute(&mut *tx).await?;
                (None, false)
            }
            Ok(_) => (Some("invalid_response"), false),
            Err(e) => {
                eprintln!(
                    "Fintar: {} {}",
                    e.code,
                    e.request_id.as_deref().unwrap_or("-")
                );
                (
                    Some(e.code),
                    matches!(e.code, "rate_limited" | "network" | "upstream"),
                )
            }
        };
        if error == Some("verification_required") {
            sqlx::query("update portal_ops set verification=true")
                .execute(&mut *tx)
                .await?;
        }
        if let Some(code) = error {
            sqlx::query(
                "update invoices set status=$2 where id=$1::text::uuid and provider is null",
            )
            .bind(&id)
            .bind(if retry || code == "invalid_response" {
                "UNKNOWN"
            } else {
                "FAILED"
            })
            .execute(&mut *tx)
            .await?;
        }
        sqlx::query("update fintar_creates set last_error=$2,retry_at=case when $3 then now()+$4::int*interval '1 second' end where invoice=$1::text::uuid").bind(id).bind(error).bind(retry && attempts<7).bind(1i32<<attempts.min(7)).execute(&mut *tx).await?;
        tx.commit().await?;
    }
    Ok(())
}
pub fn instrument(r: &RemoteInvoice) -> Option<Value> {
    let p = r.payment.as_ref()?;
    let mut result = match r.payment_method.as_deref()? {
        "qris" => json!({"qr_string":p["qr_string"].as_str()?}),
        _ => {
            json!({"payment_code":p["payment_code"].as_str()?,"bank":p["bank"],"display_name":p["display_name"]})
        }
    };
    result["instructions"] = json!(r.instructions);
    Some(result)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn names() {
        assert_eq!(bank_name("Budi & Co."), "Budi Co");
        assert_eq!(bank_name("José"), "Jose");
        assert_eq!(bank_name("東京"), "Pelanggan ZetaVNC");
        assert_eq!(bank_name(&"A".repeat(80)).len(), 30);
    }
}
