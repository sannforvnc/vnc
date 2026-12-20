use super::*;
use argon2::{Argon2, PasswordHasher, password_hash::SaltString};
use hmac::{Hmac, Mac};

fn mac(pepper: &str, value: &str) -> Result<Hmac<Sha256>> {
    let mut h =
        Hmac::new_from_slice(pepper.as_bytes()).map_err(|_| Error(503, "Email belum tersedia"))?;
    h.update(value.as_bytes());
    Ok(h)
}
fn keyed(pepper: &str, value: &str) -> Result<String> {
    Ok(hex::encode(mac(pepper, value)?.finalize().into_bytes()))
}

pub(super) async fn form(
    Extension(auth::Host(admin)): Extension<auth::Host>,
    req: axum::extract::OriginalUri,
) -> Result<Markup> {
    if admin {
        return Err(Error(403, "Khusus pelanggan"));
    }
    let signup = req.0.path() == "/daftar";
    let title = if signup {
        "Buat akun"
    } else {
        "Atur ulang kata sandi"
    };
    Ok(page(
        title,
        html! {section.card.narrow{h1{(title)}p{"Kirim kode ke email Anda. Kode berlaku 10 menit."}
        form method="post"{label{"Email" input required type="email" name="email";}button{"Kirim kode"}}
        a href="/masuk"{"Kembali ke login"}}},
    ))
}

#[derive(Deserialize)]
pub(super) struct Info {
    email: String,
    code: Option<String>,
    password: Option<String>,
    name: Option<String>,
}
pub(super) async fn submit(
    State(app): State<App>,
    Extension(auth::Host(admin)): Extension<auth::Host>,
    req: axum::extract::OriginalUri,
    headers: HeaderMap,
    Form(info): Form<Info>,
) -> Result {
    if admin {
        return Err(Error(403, "Khusus pelanggan"));
    }
    let pepper = env::var("EMAIL_PEPPER")
        .or_else(|_| env::var("VPS_SECRET_KEY"))
        .ok()
        .filter(|s| s.len() >= 32)
        .ok_or(Error(503, "Layanan email belum terhubung."))?;
    let signup = req.0.path() == "/daftar";
    let kind = if signup { "verify" } else { "reset" };
    let email = info.email.trim().to_lowercase();
    if email.len() > 254
        || email.split('@').count() != 2
        || !email
            .split_once('@')
            .is_some_and(|(a, b)| !a.is_empty() && b.contains('.'))
        || email
            .chars()
            .any(|c| c.is_control() || c.is_whitespace() || "<>,;".contains(c))
    {
        return Err(Error(400, "Periksa email Anda."));
    }
    let ip = keyed(
        &pepper,
        &format!(
            "ip:{}",
            headers
                .get("x-real-ip")
                .and_then(|h| h.to_str().ok())
                .unwrap_or("local")
        ),
    )?;
    let mut tx = app.db.begin().await?;
    sqlx::query("select pg_advisory_xact_lock(325,hashtext($1))")
        .bind(&email)
        .execute(&mut *tx)
        .await?;
    if let Some(code) = info.code {
        let password = info.password.unwrap_or_default();
        let name = info.name.unwrap_or_default();
        if !(12..=128).contains(&password.chars().count())
            || (signup && !(1..=100).contains(&name.trim().chars().count()))
        {
            return Err(Error(400, "Periksa nama dan panjang kata sandi."));
        }
        let invalid = || Error(400, "Kode salah atau kedaluwarsa.");
        let (id,uid,expected)=sqlx::query_as::<_,(String,i32,String)>("select id::text,uid,code_hash from email_codes where email=$1 and scope=$2 and used_at is null and expires>now() and attempts<5 order by created desc limit 1 for update").bind(&email).bind(kind).fetch_optional(&mut *tx).await?.ok_or_else(invalid)?;
        let ok = mac(&pepper, &format!("{id}:{code}"))?
            .verify_slice(&hex::decode(expected).unwrap_or_default())
            .is_ok();
        sqlx::query("update email_codes set attempts=attempts+1, used_at=case when $1 then now() end where id=$2::text::uuid").bind(ok).bind(id).execute(&mut *tx).await?;
        if !ok {
            tx.commit().await?;
            return Err(invalid());
        }
        let salt = random()?;
        let hash = tokio::task::spawn_blocking(move || {
            let salt = SaltString::encode_b64(&salt.as_bytes()[..24])?;
            Argon2::default()
                .hash_password(password.as_bytes(), &salt)
                .map(|p| p.to_string())
        })
        .await
        .map_err(|_| invalid())?
        .map_err(|_| invalid())?;
        if sqlx::query("update users set hash=$1,email_verified_at=coalesce(email_verified_at,now()),name=case when $4 then $5 else name end where id=$2 and email=$3 and not suspended and (not $4 or (not legacy_email and email_verified_at is null))").bind(hash).bind(uid).bind(&email).bind(signup).bind(name.trim()).execute(&mut *tx).await?.rows_affected()!=1{return Err(invalid())}
        sqlx::query("delete from tokens where uid=$1")
            .bind(uid)
            .execute(&mut *tx)
            .await?;
        sqlx::query("update email_codes set used_at=now() where uid=$1 and used_at is null")
            .bind(uid)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        return Ok(Redirect::to("/masuk").into_response());
    }
    sqlx::query("select pg_advisory_xact_lock(324,hashtext($1))")
        .bind(&ip)
        .execute(&mut *tx)
        .await?;
    let blocked=sqlx::query_scalar::<_,bool>("select count(*) filter(where email=$1)>=5 or count(*) filter(where ip_hash=$2)>=30 or count(*) filter(where email=$1 and created>now()-interval '60 seconds')>0 from email_codes where created>now()-interval '1 hour'").bind(&email).bind(&ip).fetch_one(&mut *tx).await?;
    if !blocked {
        if signup {
            sqlx::query("insert into users(name,email) values('Pelanggan',$1) on conflict(email) do nothing").bind(&email).execute(&mut *tx).await?;
        }
        if let Some(uid)=sqlx::query_scalar::<_,i32>("select id from users where email=$1 and not suspended and (not $2 or (email_verified_at is null and not legacy_email))").bind(&email).bind(signup).fetch_optional(&mut *tx).await?{
 let id:String=sqlx::query_scalar("select gen_random_uuid()::text").fetch_one(&mut *tx).await?;
 let n=u64::from_str_radix(&keyed(&pepper,&format!("otp:{id}"))?[..12],16).map_err(|_|Error(500,"Kode gagal dibuat"))?%1000000;
 let hash=keyed(&pepper,&format!("{id}:{n:06}"))?;
 sqlx::query("update email_codes set used_at=now() where uid=$1 and used_at is null and scope=$2").bind(uid).bind(kind).execute(&mut *tx).await?;
 sqlx::query("with ins as(insert into email_codes(id,uid,email,purpose,scope,code_hash,expires,ip_hash) values($1::text::uuid,$2,$3,$4,$4,$5,now()+interval '10 minutes',$6) returning *) insert into email_queue(uid,email,kind,code_id,priority) select uid,email,purpose,id,0 from ins").bind(id).bind(uid).bind(&email).bind(kind).bind(hash).bind(ip).execute(&mut *tx).await?;
 }
    }
    tx.commit().await?;
    Ok(page("Periksa email",html!{section.card.narrow{h1{"Periksa email"}p{"Jika permintaan dapat diproses, kode dikirim ke "(email)"."}form method="post"{
 input type="hidden" name="email" value=(email);
 @if signup{label{"Nama" input required name="name" maxlength="100";}}
 label{"Kode email" input required name="code" inputmode="numeric" maxlength="6";}
 label{"Kata sandi baru" input required name="password" type="password" minlength="12" maxlength="128";}
 button{"Simpan"}
 }}}).into_response())
}
