use super::*;
use argon2::{Argon2, PasswordHash, PasswordVerifier};

#[derive(Clone)]
pub(super) struct Host(pub bool);
fn name(admin: bool) -> &'static str {
    if admin { "admin" } else { "customer" }
}
pub(super) fn cookie(admin: bool, token: &str, ttl: i64) -> Result<axum::http::HeaderValue> {
    format!(
        "{}={token}; Max-Age={ttl}; Path=/; SameSite=Lax; Secure; HttpOnly",
        name(admin)
    )
    .parse()
    .map_err(|_| Error(500, "Gagal menyimpan sesi"))
}
pub(super) async fn guard(State(app): State<App>, mut req: Request, next: Next) -> Result {
    let host = req
        .headers()
        .get(header::HOST)
        .and_then(|h| h.to_str().ok())
        .unwrap_or("");
    let admin = host == app.admin;
    if !admin && host != app.customer {
        return Err(Error(421, "Host tidak dikenal"));
    }
    if req.uri().path().starts_with("/main/ws/")
        || (req.method() != "GET" && req.method() != "HEAD")
    {
        let origin = req
            .headers()
            .get(header::ORIGIN)
            .and_then(|h| h.to_str().ok())
            .unwrap_or("");
        if origin != format!("https://{host}")
            && !(host.starts_with("127.0.0.1:") && origin == format!("http://{host}"))
        {
            return Err(Error(403, "Asal permintaan tidak sesuai"));
        }
    }
    if admin && let Ok(allowed) = env::var("ADMIN_ALLOWED_IPS") {
        let ip = req
            .headers()
            .get("x-real-ip")
            .and_then(|h| h.to_str().ok())
            .and_then(|s| s.parse::<std::net::IpAddr>().ok())
            .ok_or(Error(403, "Akses dibatasi"))?;
        if !allowed.split(',').any(|s| s.trim().parse() == Ok(ip)) {
            return Err(Error(403, "Akses dibatasi"));
        }
    }
    req.extensions_mut().insert(Host(admin));
    let mut renewed = None;
    let mut signed = false;
    if let Some(token) = crate::sessions::cookie(req.headers(), name(admin)) {
        let hash = digest(token);
        let q = if admin {
            "select a.id from tokens t join admins a on a.id=t.aid join roles r on r.name=a.role where token=$1 and expires>now() and '*'=any(r.permissions)"
        } else {
            "select u.id from tokens t join users u on t.uid=u.id where token=$1 and expires>now() and (absolute_end is null or absolute_end>now()) and not suspended"
        };
        if let Some(id) = sqlx::query_scalar(q)
            .bind(&hash)
            .fetch_optional(&app.db)
            .await?
        {
            if !admin && let Some(ttl)=sqlx::query_scalar("update tokens set expires=least(absolute_end,now()+interval '720 hours') where token=$1 and expires>now() and absolute_end>expires and expires<now()+interval '360 hours' returning floor(extract(epoch from expires-now()))::bigint").bind(&hash).fetch_optional(&app.db).await?{
 renewed=Some(cookie(false,token,ttl)?);
 }
            signed = true;
            req.extensions_mut().insert(User { id, admin });
        }
    }
    let path = req.uri().path();
    if signed && path == "/masuk" {
        return Ok(Redirect::to("/").into_response());
    }
    if !signed
        && !matches!(
            path,
            "/masuk" | "/masuk/google" | "/kebijakan" | "/status" | "/daftar" | "/lupa"
        )
        && (admin || path != "/")
    {
        return Ok(Redirect::to(if app.bridge { "/login" } else { "/masuk" }).into_response());
    }
    let mut response = next.run(req).await;
    if let Some(c) = renewed
        && !response.headers().contains_key(header::SET_COOKIE)
    {
        response.headers_mut().insert(header::SET_COOKIE, c);
    }
    Ok(response)
}

pub(super) async fn login_form(Extension(Host(admin)): Extension<Host>) -> Markup {
    page(
        "Masuk",
        html! {section.card.narrow{small{(if admin{"ADMIN"}else{"PELANGGAN"})}h1{"Selamat datang kembali"}@if !admin{(google::button())}form method="post"{
        label{"Email" input type="email" name="email" autocomplete="username" required;}
        label{"Kata sandi" input type="password" name="password" autocomplete="current-password" required;}
        @if !admin{label{input type="checkbox" name="remember";" Ingat saya selama 30 hari"}}
        button{"Masuk"}@if !admin{div.row{a href="/daftar"{"Buat akun"}a href="/lupa"{"Lupa kata sandi?"}}}
        }}},
    )
}
#[derive(Deserialize)]
pub(super) struct Login {
    email: String,
    password: String,
    remember: Option<String>,
}
pub(super) async fn login(
    State(app): State<App>,
    Extension(Host(admin)): Extension<Host>,
    headers: HeaderMap,
    Form(data): Form<Login>,
) -> Result {
    let email = data.email.trim().to_lowercase();
    let bad = || Error(401, "Email atau kata sandi salah.");
    if email.len() > 254 || data.password.len() > 512 {
        return Err(bad());
    }
    let key = digest(&format!("{}:{email}", name(admin)));
    let ip = headers
        .get("x-real-ip")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("local");
    for (k, max) in [(digest(&format!("ip:{ip}")), 30i32), (key.clone(), 5)] {
        limit(&app.db, &k, max).await?;
    }
    let q = if admin {
        "select a.id,hash from admins a join roles r on a.role=r.name where email=$1 and '*'=any(permissions)"
    } else {
        "select id,hash from users where email=$1 and not suspended and hash is not null and (legacy_email or email_verified_at is not null)"
    };
    let (id, hash) = sqlx::query_as::<_, (i32, String)>(q)
        .bind(email)
        .fetch_optional(&app.db)
        .await?
        .ok_or_else(bad)?;
    let mut tx = app.db.begin().await?;
    let saved = hash.clone();
    if !password_valid(hash, data.password).await {
        return Err(bad());
    }
    let check = if admin {
        "select id from admins where id=$1 and hash=$2 for update"
    } else {
        "select id from users where id=$1 and hash=$2 and not suspended for update"
    };
    if sqlx::query(check)
        .bind(id)
        .bind(saved)
        .fetch_optional(&mut *tx)
        .await?
        .is_none()
    {
        return Err(bad());
    }
    session(
        tx,
        &headers,
        id,
        admin,
        !admin && data.remember.is_some(),
        key,
    )
    .await
}
pub(super) async fn password_valid(hash: String, password: String) -> bool {
    tokio::task::spawn_blocking(move || {
        PasswordHash::new(&hash).is_ok_and(|h| {
            Argon2::default()
                .verify_password(password.as_bytes(), &h)
                .is_ok()
        })
    })
    .await
    .unwrap_or(false)
}
pub(super) async fn session(
    mut tx: sqlx::Transaction<'_, sqlx::Postgres>,
    headers: &HeaderMap,
    id: i32,
    admin: bool,
    remember: bool,
    key: String,
) -> Result {
    let token = random()?;
    let device = headers
        .get(header::USER_AGENT)
        .and_then(|h| h.to_str().ok())
        .unwrap_or("")
        .chars()
        .take(200)
        .collect::<String>();
    sqlx::query("insert into tokens(token,uid,aid,device,expires,absolute_end) values($1,$2,$3,$4,now()+case when $5 then interval '720 hours' else interval '12 hours' end,case when $5 then now()+interval '2160 hours' end)").bind(digest(&token)).bind((!admin).then_some(id)).bind(admin.then_some(id)).bind(device).bind(remember).execute(&mut *tx).await?;
    sqlx::query("delete from login_limits where account_key=$1")
        .bind(key)
        .execute(&mut *tx)
        .await?;
    if !admin {
        sqlx::query("insert into notifications(uid,message) values($1,'Login baru ke akun Anda.')")
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok((
        [(
            header::SET_COOKIE,
            cookie(admin, &token, if remember { 2592000 } else { 43200 })?,
        )],
        Redirect::to("/"),
    )
        .into_response())
}
pub(super) async fn logout(State(app): State<App>, Extension(u): Extension<User>) -> Result {
    sqlx::query(if u.admin {
        "delete from tokens where aid=$1"
    } else {
        "delete from tokens where uid=$1"
    })
    .bind(u.id)
    .execute(&app.db)
    .await?;
    Ok((
        [(header::SET_COOKIE, cookie(u.admin, "", 0)?)],
        Redirect::to(if app.bridge { "/login" } else { "/masuk" }),
    )
        .into_response())
}

pub(super) async fn limit(db: &PgPool, k: &str, max: i32) -> Result<()> {
    let allowed=sqlx::query_scalar::<_,bool>("insert into login_limits(account_key,failures,updated) values($1,1,now()) on conflict(account_key) do update set failures=case when login_limits.updated<now()-interval '15 minutes' then 1 else login_limits.failures+1 end,updated=now() where login_limits.updated<now()-interval '15 minutes' or login_limits.failures<$2 returning true").bind(k).bind(max).fetch_optional(db).await?;
    if allowed.is_none() {
        return Err(Error(
            429,
            "Terlalu banyak percobaan. Coba lagi dalam 15 menit.",
        ));
    }
    Ok(())
}
