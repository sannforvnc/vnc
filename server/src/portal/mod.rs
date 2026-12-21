use crate::{checkout, fintar_client::Fintar, slots};
use axum::{
    Form, Router,
    extract::{Extension, Path, Request, State},
    http::{HeaderMap, StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Redirect, Response},
    routing::{get, post},
};
use maud::{DOCTYPE, Markup, html};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use sqlx::{PgPool, Row};
use std::{env, sync::Arc, time::Duration};
use tower_http::{compression::CompressionLayer, services::ServeDir};
mod account;
mod admin;
mod auth;
mod catalog;
mod civo;
mod cloud;
mod engine;
mod google;
mod members;
mod pages;
mod payment;
mod plans;
mod player;
mod vps;

struct Config {
    db: PgPool,
    customer: String,
    admin: String,
    api: Option<Fintar>,
    catalog: checkout::Catalog,
    bearer: String,
    minutes: i32,
    bridge: bool,
    viewers: Arc<tokio::sync::Semaphore>,
}
type App = Arc<Config>;
#[derive(Clone)]
struct User {
    id: i32,
    admin: bool,
}
struct Error(u16, &'static str);
type Result<T = Response> = std::result::Result<T, Error>;
impl From<sqlx::Error> for Error {
    fn from(e: sqlx::Error) -> Self {
        eprintln!(
            "Kueri gagal: {:?}",
            e.as_database_error().and_then(|e| e.code())
        );
        Self(503, "Data belum dapat dimuat. Coba lagi.")
    }
}
impl IntoResponse for Error {
    fn into_response(self) -> Response {
        (StatusCode::from_u16(self.0).unwrap_or(StatusCode::BAD_REQUEST),page("Perhatian",html!{section.card{h1{"Permintaan belum berhasil"}p{(self.1)}a.btn href="/"{"Kembali ke beranda"}}})).into_response()
    }
}
fn digest(s: &str) -> String {
    hex::encode(Sha256::digest(s))
}
fn random() -> Result<String> {
    use std::io::Read;
    let mut buf = [0; 32];
    std::fs::File::open("/dev/urandom")
        .and_then(|mut f| f.read_exact(&mut buf))
        .map_err(|_| Error(503, "Sesi belum tersedia"))?;
    Ok(hex::encode(buf))
}
fn rupiah(n: impl ToString) -> String {
    let mut s = n.to_string();
    for i in (1..=s.len()).rev().step_by(3).skip(1) {
        s.insert(i, '.')
    }
    format!("Rp{s}")
}
pub async fn serve(db: PgPool, bridge: bool) -> crate::Result<()> {
    let customer = env::var("WEB_HOST")?;
    let admin = env::var("ADMIN_HOST")?;
    if customer == admin || customer.is_empty() || admin.is_empty() {
        return Err(crate::invalid("Periksa WEB_HOST dan ADMIN_HOST").into());
    }
    let port = env::var("PORT")?.parse::<u16>()?;
    let live = !bridge && crate::live_site();
    if live
        && (env::var_os("ZETA_FIXTURE_PORT").is_some()
            || env::var("FINTAR_SANDBOX").as_deref() != Ok("0"))
    {
        return Err(crate::invalid("Portal live menolak fixture dan pembayaran Sandbox").into());
    }
    let signing = if live {
        "FINTAR_WEBHOOK_SECRET"
    } else {
        "FINTAR_WEBHOOK_SECRET_TEST"
    };
    let api = match env::var("ZETA_FIXTURE_PORT") {
        Ok(p) => Some(Fintar::fixture(p.parse()?)?),
        Err(_) if live || env::var("FINTAR_SANDBOX").as_deref() == Ok("1") => {
            let key = env::var("FINTAR_API_KEY").unwrap_or_default();
            if key.trim().is_empty() || env::var(signing).unwrap_or_default().trim().is_empty() {
                None
            } else {
                Some(Fintar::configured(key, live)?)
            }
        }
        Err(_) => None,
    };
    // Sandbox webhooks can be verified without letting test money credit a live wallet.
    let test_only = crate::upgrading() && !live;
    let bearer = env::var("FINTAR_FEE_BEARER").unwrap_or_else(|_| "customer".into());
    let minutes = env::var("FINTAR_VA_EXPIRES_MINUTES").map_or(Ok(1440), |v| v.parse::<i32>())?;
    if !matches!(bearer.as_str(), "customer" | "merchant") || !(1..=1440).contains(&minutes) {
        return Err(crate::invalid("Periksa konfigurasi pembayaran").into());
    }
    let probe = env::var_os("ZETA_PROBE").is_some();
    if !probe
        && !bridge
        && (live && env::var_os("CIVO_TOKEN").is_some()
            || !live && env::var_os("ZETA_CIVO_FIXTURE_PORT").is_some())
    {
        let provider = civo::Provider::configured(live)
            .map_err(|_| crate::invalid("Periksa konfigurasi VPS"))?;
        tokio::spawn(provider.run(db.clone()));
    }
    let app = Arc::new(Config {
        db: db.clone(),
        customer,
        admin,
        api: if test_only { None } else { api },
        catalog: Default::default(),
        bearer,
        minutes,
        bridge,
        viewers: Arc::new(tokio::sync::Semaphore::new(32)),
    });
    let play = Router::new()
        .route("/main/", get(player::index))
        .route("/main/{id}", get(player::screen));
    if bridge {
        let router = play
            .route_layer(middleware::from_fn_with_state(app.clone(), auth::guard))
            .with_state(app)
            .route("/main/health/ready", get(crate::health).with_state(db))
            .nest_service("/main/static", ServeDir::new("server/assets"))
            .layer(middleware::from_fn(headers));
        return Ok(axum::serve(
            tokio::net::TcpListener::bind(("127.0.0.1", port)).await?,
            router,
        )
        .await?);
    }
    if !probe
        && let (Ok(mailer), Ok(pepper)) = (env::var("ZETA_SENDMAIL"), env::var("EMAIL_PEPPER"))
        && pepper.len() >= 32
        && std::path::Path::new(&mailer).is_absolute()
    {
        let mail_db = db.clone();
        tokio::spawn(async move {
            loop {
                if account::deliver(&mail_db, &pepper, &mailer).await.is_err() {
                    eprintln!("Pengiriman kode tertunda")
                }
                tokio::time::sleep(Duration::from_secs(1)).await;
            }
        });
    }
    let mut router = play
        .route("/main/api/start", post(engine::start))
        .route("/main/api/restart", post(engine::restart))
        .route("/main/api/access", post(engine::access))
        .route("/main/api/session", post(engine::stop))
        .route("/main/ws/{id}", get(engine::stream))
        .route("/", get(pages::home))
        .route("/vps", get(vps::list).post(vps::buy))
        .route("/admin/vps", get(vps::panel).post(vps::change))
        .route("/cloud", get(cloud::list).post(cloud::buy))
        .route("/admin/cloud", get(cloud::panel).post(cloud::change))
        .route("/cloud/akses", post(cloud::reveal))
        .route("/kebijakan", get(pages::policy))
        .route("/status", get(pages::status))
        .route("/masuk/google", post(google::login))
        .route("/masuk", get(auth::login_form).post(auth::login))
        .route("/daftar", get(account::form).post(account::submit))
        .route("/lupa", get(account::form).post(account::submit))
        .route("/akun/sandi", post(account::change_password))
        .route("/keluar", post(auth::logout))
        .route(
            "/deposit",
            get(payment::deposit).post(payment::deposit_post),
        )
        .route("/deposit/{id}", get(payment::invoice).post(payment::check))
        .route("/admin/pelanggan", get(members::list).post(members::change))
        .route("/admin/paket", get(plans::list).post(plans::change))
        .route("/admin/region", post(catalog::region))
        .route("/admin/katalog", get(catalog::panel).post(catalog::toggle))
        .route(
            "/admin/jar",
            post(catalog::upload).layer(axum::extract::DefaultBodyLimit::max(10485760)),
        )
        .route("/admin/audit.csv", get(admin::export))
        .route("/admin/{view}", get(admin::monitor))
        .route("/admin", get(admin::panel).post(admin::change))
        .route("/{section}", get(pages::section).post(pages::change))
        .route_layer(middleware::from_fn_with_state(app.clone(), auth::guard))
        .with_state(app.clone())
        .merge(
            Router::new()
                .route("/api/health", get(crate::health))
                .with_state(db.clone()),
        )
        .nest_service("/main/static", ServeDir::new("server/assets"))
        .nest_service("/assets", ServeDir::new("server/assets"));
    if app.api.is_some() || test_only {
        let secret = env::var(signing)?;
        if secret.trim().is_empty() {
            return Err(crate::invalid("Secret uji kosong").into());
        }
        router = router.merge(crate::fintar_webhook::routes(db.clone(), live, secret));
    }
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", port)).await?;
    if !probe {
        tokio::spawn(async move {
            loop {
                if let Some(api) = &app.api {
                    if checkout::issue(&app.db, api).await.is_err() {
                        eprintln!("Gagal menerbitkan invoice")
                    }
                    if crate::fintar_poll::poll_once(&app.db, api, live)
                        .await
                        .is_err()
                    {
                        eprintln!("Gagal memeriksa pembayaran")
                    }
                }
                tokio::time::sleep(Duration::from_secs(2)).await;
            }
        });
        tokio::spawn(async move {
            loop {
                engine::sweep(&db).await;
                if slots::reconcile(&db).await.is_err() {
                    eprintln!("Docker tidak tersedia, slot dipertahankan")
                }
                tokio::time::sleep(Duration::from_secs(30)).await;
            }
        });
    }
    axum::serve(
        listener,
        router
            .layer(CompressionLayer::new())
            .layer(middleware::from_fn(headers)),
    )
    .await?;
    Ok(())
}
async fn headers(req: Request, next: Next) -> Response {
    let popup = matches!(req.uri().path(), "/masuk" | "/daftar") && google::enabled_for(&req);
    let mut res = next.run(req).await;
    for (k, v) in [
        ("cache-control", "no-store"),
        ("x-content-type-options", "nosniff"),
        ("referrer-policy", "same-origin"),
        (
            "content-security-policy",
            "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'; img-src 'self' data:",
        ),
    ] {
        res.headers_mut()
            .insert(k, axum::http::HeaderValue::from_static(v));
    }
    if popup {
        res.headers_mut().insert(
            "cross-origin-opener-policy",
            axum::http::HeaderValue::from_static("same-origin-allow-popups"),
        );
        res.headers_mut().insert("content-security-policy",axum::http::HeaderValue::from_static("default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'; img-src 'self' data:; script-src 'self' https://apis.google.com; frame-src https://accounts.google.com https://*.firebaseapp.com; connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com https://*.firebaseapp.com"));
    }
    res
}
fn page(title: &str, content: Markup) -> Markup {
    html! {(DOCTYPE)html lang="id"{head{
    meta charset="utf-8";meta name="viewport" content="width=device-width, initial-scale=1";
    title{(title)" · ZetaVNC"}
    link rel="stylesheet" href="/assets/site.css";
    link rel="manifest" href="/assets/app.webmanifest";
    link rel="icon" href="/assets/icon.svg";
    meta name="htmx-config" content=r#"{"allowEval":false,"includeIndicatorStyles":false,"historyCacheSize":0}"#;
    script defer src="/assets/htmx.min.js"{}
    script defer src="/assets/site.js"{}
    }
    body{header{nav{a.logo href="/"{img src="/assets/icon.svg" alt="" width="36" height="36";"ZetaVNC"}a href="/status"{"Status"}button #theme type="button" aria-label="Ganti tema"{"◐"}a.btn href="/masuk"{"Akun"}}}
    main{(content)footer{a href="/kebijakan"{"Syarat layanan, refund dan kontak"}}}
    }}}
}
fn menu() -> Markup {
    html! {div.menu{@for (link,label) in [("/","Beranda"),("/sesi","Emulator"),("/game","Katalog"),("/paket","Paket"),("/deposit","Deposit"),("/cloud","Akun cloud"),("/vps","VPS"),("/voucher","Voucher"),("/bantuan","Bantuan"),("/akun","Akun")]{a href=(link){(label)}}}}
}
fn customer(user: &User) -> Result<i32> {
    if user.admin {
        Err(Error(403, "Buka portal pelanggan."))
    } else {
        Ok(user.id)
    }
}
