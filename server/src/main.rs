use argon2::{Argon2, PasswordHasher, password_hash::SaltString};
use axum::{Router, extract::State, http::StatusCode, response::IntoResponse, routing::get};
use sqlx::{
    PgPool,
    postgres::{PgConnectOptions, PgPoolOptions, PgSslMode},
};
use std::{env, error::Error, fs, io, path::Path};
use tokio::net::TcpListener;

mod checkout;
mod fintar_client;
mod fintar_poll;
mod fintar_webhook;
mod portal;
mod sessions;
mod settlement;
mod slots;

type Result<T> = std::result::Result<T, Box<dyn Error>>;

fn invalid(message: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidInput, message)
}

async fn connect() -> Result<PgPool> {
    // Development parity checks connect only to the local peer-authenticated socket.
    let db = env::var("PGDATABASE").unwrap_or_else(|_| "zetavnc".into());
    let pool = PgPoolOptions::new()
        .max_connections(5)
        .connect_with(
            PgConnectOptions::new()
                .socket("/var/run/postgresql")
                .database(&db)
                .ssl_mode(PgSslMode::Disable),
        )
        .await
        .map_err(|_| io::Error::other("Koneksi PostgreSQL lokal gagal"))?;
    Ok(pool)
}

async fn migrate(pool: &PgPool, folder: &Path) -> Result<()> {
    let mut files = fs::read_dir(folder)?.collect::<std::io::Result<Vec<_>>>()?;
    files.sort_unstable_by_key(|entry| entry.file_name());
    let mut tx = pool.begin().await?;
    sqlx::query("select pg_advisory_xact_lock(68131)")
        .execute(&mut *tx)
        .await?;
    sqlx::query("create table if not exists migrations(name text primary key)")
        .execute(&mut *tx)
        .await?;
    for file in files {
        let name = file.file_name();
        let name = name
            .to_str()
            .ok_or_else(|| invalid("Nama migrasi harus UTF-8"))?;
        if !name.ends_with(".sql") || !file.file_type()?.is_file() {
            return Err(invalid("Direktori migrasi harus berisi file SQL saja").into());
        }
        if sqlx::query("insert into migrations values($1) on conflict do nothing")
            .bind(name)
            .execute(&mut *tx)
            .await?
            .rows_affected()
            > 0
        {
            sqlx::raw_sql(&fs::read_to_string(file.path())?)
                .execute(&mut *tx)
                .await
                .map_err(|_| io::Error::other(format!("Migrasi gagal: {name}")))?;
        }
    }
    if let Ok(password) = env::var("ADMIN_PASSWORD")
        && password.encode_utf16().count() >= 12
    {
        let email =
            env::var("ADMIN_EMAIL").map_err(|_| invalid("Isi ADMIN_EMAIL untuk admin pertama"))?;
        if email.is_empty() {
            return Err(invalid("Isi ADMIN_EMAIL untuk admin pertama").into());
        }
        let mut bytes = [0u8; 16];
        use std::io::Read;
        fs::File::open("/dev/urandom")?.read_exact(&mut bytes)?;
        let salt = SaltString::encode_b64(&bytes)
            .map_err(|_| io::Error::other("Salt Argon2 tidak dapat dibuat"))?;
        let hash = Argon2::default()
            .hash_password(password.as_bytes(), &salt)
            .map_err(|_| io::Error::other("Hash Argon2 gagal dibuat"))?;
        sqlx::query("insert into admins(email,hash) values($1,$2) on conflict do nothing")
            .bind(email)
            .bind(hash.to_string())
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(())
}

async fn health(State(pool): State<PgPool>) -> impl IntoResponse {
    if matches!(
        sqlx::query_scalar::<_, i32>("select 1")
            .fetch_one(&pool)
            .await,
        Ok(1)
    ) {
        (
            StatusCode::OK,
            [(axum::http::header::CONTENT_TYPE, "application/json")],
            "[{\"api\":\"porting\",\"ok\":1}]",
        )
    } else {
        (
            StatusCode::SERVICE_UNAVAILABLE,
            [(axum::http::header::CONTENT_TYPE, "application/json")],
            "[{\"api\":\"porting\",\"ok\":0}]",
        )
    }
}

fn verify_test_database() -> Result<()> {
    let database = env::var("PGDATABASE").unwrap_or_default();
    if database
        .strip_prefix("zeta_rust_test_")
        .is_none_or(str::is_empty)
    {
        return Err(invalid("Gunakan database uji dengan awalan zeta_rust_test_").into());
    }
    Ok(())
}

#[tokio::main(worker_threads = 2)]
async fn main() -> Result<()> {
    let args = env::args().skip(1).collect::<Vec<_>>();
    match args.as_slice() {
        [mode, folder] if mode == "migrate" => {
            migrate(&connect().await?, Path::new(folder)).await?
        }
        [mode] if mode=="upgrade" && upgrading() => {
            if env::var_os("ZETA_FIXTURE_PORT").is_some() || env::var_os("ZETA_CIVO_FIXTURE_PORT").is_some(){return Err(invalid("Fixture tidak diizinkan").into());}
            portal::serve(connect().await?,false).await?;
        }
        [mode] if mode=="site" && env::var("PGDATABASE").as_deref()==Ok("zeta_rust_site") => {
            if sqlx::query_scalar::<_,bool>("select exists(select 1 from invoices where not livemode)").fetch_one(&connect().await?).await?{
                return Err(invalid("Jangan gunakan database Sandbox untuk site").into());
            }
            portal::serve(connect().await?,false).await?;
        }
        [mode] if mode=="portal" => {
            verify_test_database()?;
            portal::serve(connect().await?,false).await?;
        }
        [mode] if mode=="player" => {
            portal::serve(connect().await?,true).await?;
        }
        [mode] if mode == "check" => {
            let server = TcpListener::bind("127.0.0.1:3300").await?;
            axum::serve(
                server,
                Router::new()
                    .route("/api/health", get(health))
                    .with_state(connect().await?),
            )
            .await?;
        }
        [mode] if mode == "check-fintar" => {
            verify_test_database()?;
            let key = env::var("FINTAR_API_KEY").unwrap_or_default();
            let live = if key.strip_prefix("ft_live_").is_some_and(|s| !s.is_empty()) {
                true
            } else if key.strip_prefix("ft_test_").is_some_and(|s| !s.is_empty()) {
                false
            } else {
                return Err(invalid("Mode Fintar belum dikonfigurasi").into());
            };
            let secret = env::var(if live {
                "FINTAR_WEBHOOK_SECRET"
            } else {
                "FINTAR_WEBHOOK_SECRET_TEST"
            })
            .unwrap_or_default();
            if secret.is_empty() {
                return Err(invalid("Signing secret Fintar belum dikonfigurasi").into());
            }
            let pool = connect().await?;
            let port = env::var("ZETA_TEST_PORT").map_or(Ok(3300), |s| s.parse::<u16>())?;
            let server = TcpListener::bind(("127.0.0.1", port)).await?;
            axum::serve(
                server,
                Router::new()
                    .route("/api/health", get(health))
                    .with_state(pool.clone())
                    .merge(fintar_webhook::routes(pool, live, secret)),
            )
            .await?;
        }
        [mode, port] if mode == "check-sessions" => {
            verify_test_database()?;
            let pool = connect().await?;
            let server = TcpListener::bind(("127.0.0.1", port.parse::<u16>()?)).await?;
            axum::serve(server, Router::new()
                .route("/api/health", get(health)).with_state(pool.clone())
                .merge(sessions::routes(pool))).await?;
        }
        [mode, port] if mode == "check-fintar-poll" => {
            verify_test_database()?;
            let client = fintar_client::Fintar::fixture(port.parse::<u16>()?)?;
            fintar_poll::poll_once(&connect().await?, &client, false).await?;
        }
        _ => return Err(invalid(
            "Gunakan migrate <folder-sql>, check, check-fintar, check-fintar-poll <port-uji>, atau check-sessions <port-uji>",
        )
        .into()),
    }
    Ok(())
}

fn upgrading() -> bool {
    env::var("ZETA_EXISTING_DB")
        .is_ok_and(|s| !s.is_empty() && env::var("PGDATABASE").as_ref() == Ok(&s))
}
fn live_site() -> bool {
    env::var("PGDATABASE").as_deref() == Ok("zeta_rust_site")
        || (upgrading() && env::var("FINTAR_SANDBOX").as_deref() == Ok("0"))
}
