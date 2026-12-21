use super::*;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD as B64};
use ring::signature::{RSA_PKCS1_2048_8192_SHA256, RsaPublicKeyComponents};
use serde_json::Value;

const INVALID: Error = Error(401, "Verifikasi Google gagal. Silakan masuk kembali.");
const OFFLINE: Error = Error(503, "Google belum tersedia. Coba lagi nanti.");
pub(super) fn enabled_for(req: &Request) -> bool {
    config().is_some()
        && env::var("WEB_HOST").is_ok_and(|h| {
            req.headers()
                .get(header::HOST)
                .is_some_and(|v| v == h.as_str())
        })
}
fn config() -> Option<[String; 4]> {
    let project = env::var("FIREBASE_PROJECT_ID").ok()?;
    let values = [
        env::var("VITE_FIREBASE_API_KEY").ok()?,
        env::var("VITE_FIREBASE_AUTH_DOMAIN").ok()?,
        env::var("VITE_FIREBASE_APP_ID").ok()?,
        env::var("VITE_FIREBASE_PROJECT_ID").ok()?,
    ];
    (values[3] == project && values.iter().all(|v| !v.is_empty())).then_some(values)
}
pub(super) fn button() -> Markup {
    html! { @if let Some([key,domain,app,project])=config(){
        button #google type="button" data-key=(key) data-domain=(domain) data-app=(app) data-project=(project) {
            "Masuk dengan Google"
        }
        p #google-status role="status" {}
        script type="module" src="/assets/google.js"{}
    }}
}

#[derive(Deserialize)]
struct Identity {
    iss: String,
    aud: String,
    sub: String,
    exp: i64,
    iat: i64,
    auth_time: i64,
    email: String,
    email_verified: bool,
    firebase: Value,
    name: Option<String>,
    nbf: Option<i64>,
}

fn verify(token: &str, project: &str, keys: &Value, now: i64) -> Option<Identity> {
    let (data, sig) = token.rsplit_once('.')?;
    let (header, body) = data.split_once('.')?;
    let h: Value = serde_json::from_slice(&B64.decode(header).ok()?).ok()?;
    if h["alg"] != "RS256" || h.get("crit").is_some() {
        return None;
    }
    let kid = h["kid"].as_str()?;
    let key = keys["keys"]
        .as_array()?
        .iter()
        .find(|k| k["kid"] == kid && k["kty"] == "RSA" && k["alg"] == "RS256")?;
    let public = RsaPublicKeyComponents {
        n: B64.decode(key["n"].as_str()?).ok()?,
        e: B64.decode(key["e"].as_str()?).ok()?,
    };
    public
        .verify(
            &RSA_PKCS1_2048_8192_SHA256,
            data.as_bytes(),
            &B64.decode(sig).ok()?,
        )
        .ok()?;
    let mut g: Identity = serde_json::from_slice(&B64.decode(body).ok()?).ok()?;
    g.email = g.email.trim().to_lowercase();
    (g.iss == format!("https://securetoken.google.com/{project}")
        && g.aud == project
        && g.exp > now
        && g.iat <= now
        && g.auth_time > 0
        && g.auth_time <= g.iat
        && g.auth_time >= now - 3600
        && g.nbf.is_none_or(|n| n <= now)
        && (1..=128).contains(&g.sub.len())
        && !g.sub.contains('\0')
        && g.email_verified
        && g.firebase["sign_in_provider"] == "google.com"
        && g.email.len() <= 254
        && g.email
            .split_once('@')
            .is_some_and(|(a, b)| !a.is_empty() && b.contains('.') && !b.contains('@'))
        && !g
            .email
            .chars()
            .any(|c| c.is_whitespace() || c.is_control() || "<>,;".contains(c)))
    .then_some(g)
}

async fn identity(token: &str, project: &str) -> Result<Identity> {
    use std::time::Instant;
    static CACHE: tokio::sync::Mutex<Option<(Instant, Value)>> =
        tokio::sync::Mutex::const_new(None);
    let mut cache = CACHE.lock().await;
    if cache
        .as_ref()
        .is_none_or(|(t, _)| t.elapsed() >= Duration::from_secs(300))
    {
        let keys=reqwest::Client::builder().timeout(Duration::from_secs(8)).build().map_err(|_|OFFLINE)?
         .get("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com")
         .send().await.and_then(|r|r.error_for_status()).map_err(|_|OFFLINE)?.json::<Value>().await.map_err(|_|OFFLINE)?;
        *cache = Some((Instant::now(), keys));
    }
    verify(
        token,
        project,
        &cache.as_ref().ok_or(OFFLINE)?.1,
        chrono::Utc::now().timestamp(),
    )
    .ok_or(INVALID)
}

#[derive(Deserialize)]
pub(super) struct Login {
    token: String,
    remember: Option<String>,
    password: Option<String>,
    code: Option<String>,
}
pub(super) async fn login(
    State(app): State<App>,
    Extension(auth::Host(admin)): Extension<auth::Host>,
    headers: HeaderMap,
    Form(data): Form<Login>,
) -> Result {
    if admin {
        return Err(Error(403, "Khusus pelanggan"));
    }
    let [_, _, _, project] = config().ok_or(OFFLINE)?;
    if data.token.len() > 16384 {
        return Err(INVALID);
    }
    let ip = headers
        .get("x-real-ip")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("local");
    auth::limit(&app.db, &digest(&format!("ip:{ip}")), 30).await?;
    let g = identity(&data.token, &project).await?;
    complete(&app.db, &headers, g, data).await
}

async fn complete(db: &PgPool, headers: &HeaderMap, g: Identity, data: Login) -> Result {
    let key = digest(&format!("google:{}", g.sub));
    auth::limit(db, &key, 5).await?;
    let mut tx = db.begin().await?;
    sqlx::query("select pg_advisory_xact_lock(325,hashtext($1))")
        .bind(&g.email)
        .execute(&mut *tx)
        .await?;
    let users=sqlx::query("select id,email,google_sub,hash,suspended,email_verified_at is not null or legacy_email as verified from users where email=$1 or google_sub=$2 for update").bind(&g.email).bind(&g.sub).fetch_all(&mut *tx).await?;
    let remember = data.remember.is_some();
    let id = if let Some(u) = users.first() {
        let sub: Option<String> = u.get("google_sub");
        if users.len() != 1
            || u.get::<bool, _>("suspended")
            || u.get::<String, _>("email") != g.email
            || sub.as_ref().is_some_and(|s| *s != g.sub)
        {
            return Err(INVALID);
        }
        let uid: i32 = u.get("id");
        if sub.is_none() {
            if u.get::<bool, _>("verified") {
                if let Some(password) = data.password.filter(|v| !v.is_empty()) {
                    let hash = u.get::<Option<String>, _>("hash").ok_or(INVALID)?;
                    if password.len() > 512 || !auth::password_valid(hash, password).await {
                        return Err(INVALID);
                    }
                } else if let Some(code) = data.code.filter(|v| !v.is_empty()) {
                    if !account::check_link(&mut tx, uid, &g.email, &code).await? {
                        tx.commit().await?;
                        return Err(INVALID);
                    }
                } else {
                    account::send_link(&mut tx, uid, &g.email).await?;
                    tx.commit().await?;
                    return Ok(page("Tautkan Google",html!{section.card.narrow{h1{"Tautkan Google"}p{"Konfirmasi akun "(g.email)" dengan kata sandi atau kode email."}
                    form method="post"{input type="hidden" name="token" value=(data.token);
                    @if remember {input type="hidden" name="remember" value="on";}
                    label{"Kata sandi akun" input type="password" name="password" autocomplete="current-password";}
                    label{"Atau kode email" input name="code" autocomplete="one-time-code" inputmode="numeric";}
                    button{"Tautkan dan masuk"}}a href="/lupa"{"Lupa kata sandi?"}}}).into_response());
                }
            } else {
                sqlx::query("delete from tokens where uid=$1")
                    .bind(uid)
                    .execute(&mut *tx)
                    .await?;
                sqlx::query("update users set hash=null where id=$1")
                    .bind(uid)
                    .execute(&mut *tx)
                    .await?;
            }
            sqlx::query("update email_codes set used_at=now() where uid=$1 and used_at is null")
                .bind(uid)
                .execute(&mut *tx)
                .await?;
            sqlx::query("update users set google_sub=$1,email_verified_at=coalesce(email_verified_at,now()) where id=$2").bind(g.sub).bind(uid).execute(&mut *tx).await?;
        }
        uid
    } else {
        let name = g
            .name
            .filter(|n| !n.trim().is_empty())
            .unwrap_or_else(|| g.email.clone());
        sqlx::query_scalar("insert into users(name,email,google_sub,email_verified_at) values($1,$2,$3,now()) returning id").bind(name.chars().take(150).collect::<String>()).bind(g.email).bind(g.sub).fetch_one(&mut *tx).await?
    };
    auth::session(tx, headers, id, false, remember, key).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn claims() -> Value {
        json!({"sub":"sample","email":"Demo@example.test","email_verified":true,"iss":"https://securetoken.google.com/demo","aud":"demo","exp":6000,"iat":4900,"auth_time":4800,"firebase":{"sign_in_provider":"google.com"}})
    }

    #[test]
    fn signed_firebase_identity() {
        use ring::{
            rand::SystemRandom,
            signature::{RSA_PKCS1_SHA256, RsaKeyPair},
        };
        let der = std::process::Command::new("openssl")
            .args(["genpkey", "-algorithm", "RSA", "-outform", "DER"])
            .output()
            .unwrap();
        let key = RsaKeyPair::from_der(&der.stdout).unwrap();
        use std::io::Write;
        let mut proc = std::process::Command::new("openssl")
            .args(["rsa", "-inform", "DER", "-modulus", "-noout"])
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .spawn()
            .unwrap();
        proc.stdin.take().unwrap().write_all(&der.stdout).unwrap();
        let output = String::from_utf8(proc.wait_with_output().unwrap().stdout).unwrap();
        let modulus = hex::decode(output.trim().strip_prefix("Modulus=").unwrap()).unwrap();
        let jwks = json!({"keys":[{"kid":"one","alg":"RS256","kty":"RSA","n":B64.encode(modulus),"e":"AQAB"}]});
        let sign = |payload: Value| {
            let data = format!(
                "{}.{}",
                B64.encode(br#"{"alg":"RS256","kid":"one"}"#),
                B64.encode(payload.to_string())
            );
            let mut sig = vec![0; 256];
            key.sign(
                &RSA_PKCS1_SHA256,
                &SystemRandom::new(),
                data.as_bytes(),
                &mut sig,
            )
            .unwrap();
            format!("{data}.{}", B64.encode(sig))
        };
        let token = sign(claims());
        assert_eq!(
            verify(&token, "demo", &jwks, 5000).unwrap().email,
            "demo@example.test"
        );
        assert!(verify(&token, "other", &jwks, 5000).is_none());
        assert!(verify(&token, "demo", &jwks, 6000).is_none());
        assert!(verify(&(token + "x"), "demo", &jwks, 5000).is_none());
        for (field, value) in [
            ("email_verified", json!(false)),
            ("firebase", json!({"sign_in_provider":"password"})),
            ("auth_time", json!(400)),
            ("iss", json!("other")),
            ("aud", json!("other")),
        ] {
            let mut body = claims();
            body[field] = value;
            assert!(verify(&sign(body), "demo", &jwks, 5000).is_none());
        }
    }

    #[tokio::test]
    #[ignore = "requires an isolated migrated PostgreSQL database"]
    async fn google_customer() {
        crate::verify_test_database().unwrap();
        let db = crate::connect().await.unwrap();
        let headers = HeaderMap::new();
        let attempt = |sub: &str| {
            let mut g = claims();
            g["sub"] = json!(sub);
            g["email"] = json!("google@example.test");
            complete(
                &db,
                &headers,
                serde_json::from_value(g).unwrap(),
                Login {
                    token: String::new(),
                    remember: Some("on".into()),
                    password: None,
                    code: None,
                },
            )
        };
        let first = attempt("sample").await.ok().unwrap();
        assert_eq!(first.status(), 303);
        assert!(
            first.headers()["set-cookie"]
                .to_str()
                .unwrap()
                .contains("Max-Age=2592000")
        );
        assert!(attempt("sample").await.is_ok());
        assert!(attempt("other").await.is_err());
        let count: i64 = sqlx::query_scalar(
            "select count(*) from tokens t join users u on u.id=t.uid where google_sub='sample'",
        )
        .fetch_one(&db)
        .await
        .unwrap();
        assert_eq!(count, 2);
        sqlx::query("update users set suspended=true where google_sub='sample'")
            .execute(&db)
            .await
            .unwrap();
        assert!(attempt("sample").await.is_err());
        sqlx::query("update users set suspended=false,google_sub=null where google_sub='sample'")
            .execute(&db)
            .await
            .unwrap();
        let link = attempt("sample").await.ok().unwrap();
        assert_eq!(link.status(), 200);
        assert!(!link.headers().contains_key(header::SET_COOKIE));
    }
}
