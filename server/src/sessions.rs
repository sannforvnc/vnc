use axum::{
    Json, Router,
    extract::{FromRequestParts, State},
    http::{HeaderMap, HeaderValue, StatusCode, header, request::Parts},
    response::{IntoResponse, Response},
    routing::post,
};
use serde_json::json;
use sha2::{Digest, Sha256};
use sqlx::PgPool;

#[derive(Clone)]
struct Sessions {
    pool: PgPool,
    // Reserved names for the loopback integration probe.
    customer_host: &'static str,
    admin_host: &'static str,
}

struct Identity {
    id: i32,
    admin: bool,
    token: String,
    digest: String,
}

impl Identity {
    fn cookie_name(&self) -> &'static str {
        if self.admin { "admin" } else { "customer" }
    }
}

struct Rejection(StatusCode, &'static str);

impl IntoResponse for Rejection {
    fn into_response(self) -> Response {
        (
            self.0,
            [(header::CACHE_CONTROL, "no-store")],
            Json(json!({ "error": self.1 })),
        )
            .into_response()
    }
}

impl From<sqlx::Error> for Rejection {
    fn from(_: sqlx::Error) -> Self {
        Self(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Permintaan tidak dapat diproses",
        )
    }
}

impl FromRequestParts<Sessions> for Identity {
    type Rejection = Rejection;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &Sessions,
    ) -> Result<Self, Self::Rejection> {
        let host = parts
            .headers
            .get(header::HOST)
            .and_then(|v| v.to_str().ok());
        let admin = match host {
            Some(host) if host == state.admin_host => true,
            Some(host) if host == state.customer_host => false,
            _ => {
                return Err(Rejection(
                    StatusCode::MISDIRECTED_REQUEST,
                    "Host tidak tersedia",
                ));
            }
        };

        let origin = if admin {
            "https://admin.example.test"
        } else {
            "https://customer.example.test"
        };
        if parts
            .headers
            .get(header::ORIGIN)
            .and_then(|v| v.to_str().ok())
            != Some(origin)
        {
            return Err(Rejection(StatusCode::FORBIDDEN, "Akses ditolak"));
        }

        let name = if admin { "admin" } else { "customer" };
        let token = cookie(&parts.headers, name)
            .ok_or(Rejection(StatusCode::UNAUTHORIZED, "Silakan masuk kembali"))?;
        let digest = hex::encode(Sha256::digest(token.as_bytes()));
        let query = if admin {
            "select a.id from admins a join roles r on r.name=a.role join tokens t on t.aid=a.id where token=$1 and expires>now()"
        } else {
            "select u.id from users u join tokens t on t.uid=u.id where token=$1 and expires>now()
             and (absolute_end is null or absolute_end>now()) and not suspended"
        };
        let id = sqlx::query_scalar::<_, i32>(query)
            .bind(&digest)
            .fetch_optional(&state.pool)
            .await?
            .ok_or(Rejection(StatusCode::UNAUTHORIZED, "Silakan masuk kembali"))?;
        Ok(Self {
            id,
            admin,
            token: token.to_owned(),
            digest,
        })
    }
}

pub(crate) fn cookie<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    let mut values = headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|h| h.to_str().ok())
        .flat_map(|h| h.split(';'))
        .filter_map(|p| p.trim().split_once('='))
        .filter_map(|(k, v)| (k == name).then_some(v));
    let token = values.next()?;
    // The Node issuer uses randomBytes(32).toString("hex").
    (values.next().is_none() && token.len() == 64 && token.bytes().all(|b| b.is_ascii_hexdigit()))
        .then_some(token)
}

fn ok(cookie: Option<HeaderValue>) -> Response {
    let mut result = (
        [(header::CACHE_CONTROL, "no-store")],
        Json(json!({ "ok": true })),
    )
        .into_response();
    if let Some(value) = cookie {
        result.headers_mut().insert(header::SET_COOKIE, value);
    }
    result
}

async fn activity(
    State(state): State<Sessions>,
    identity: Identity,
) -> Result<Response, Rejection> {
    if identity.admin {
        return Err(Rejection(StatusCode::FORBIDDEN, "Akses ditolak"));
    }
    let ttl = sqlx::query_scalar::<_, i64>(
        "update tokens set expires=least(now()+interval '720 hours',absolute_end)
         where token=$1 and uid=$2 and expires>now() and expires<now()+interval '360 hours'
         and absolute_end>expires returning floor(extract(epoch from expires-now()))::bigint",
    )
    .bind(identity.digest)
    .bind(identity.id)
    .fetch_optional(&state.pool)
    .await?;
    let cookie = ttl
        .map(|seconds| {
            HeaderValue::from_str(&format!(
                "customer={}; Max-Age={seconds}; Path=/; HttpOnly; Secure; SameSite=Lax",
                identity.token,
            ))
        })
        .transpose()
        .map_err(|_| Rejection(StatusCode::INTERNAL_SERVER_ERROR, "Cookie tidak tersedia"))?;
    Ok(ok(cookie))
}

async fn logout(State(state): State<Sessions>, identity: Identity) -> Result<Response, Rejection> {
    sqlx::query("delete from tokens where token=$1")
        .bind(&identity.digest)
        .execute(&state.pool)
        .await?;
    cleared(&identity)
}

async fn logout_all(
    State(state): State<Sessions>,
    identity: Identity,
) -> Result<Response, Rejection> {
    let query = if identity.admin {
        "delete from tokens where aid=$1"
    } else {
        "delete from tokens where uid=$1"
    };
    sqlx::query(query)
        .bind(identity.id)
        .execute(&state.pool)
        .await?;
    cleared(&identity)
}

fn cleared(identity: &Identity) -> Result<Response, Rejection> {
    let same_site = if identity.admin { "Strict" } else { "Lax" };
    let value = HeaderValue::from_str(&format!(
        "{}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite={same_site}",
        identity.cookie_name()
    ))
    .map_err(|_| Rejection(StatusCode::INTERNAL_SERVER_ERROR, "Cookie tidak tersedia"))?;
    Ok(ok(Some(value)))
}

pub fn routes(pool: PgPool) -> Router {
    Router::new()
        .route("/api/activity", post(activity))
        .route("/api/logout", post(logout))
        .route("/api/logout-all", post(logout_all))
        .with_state(Sessions {
            pool,
            customer_host: "customer.example.test",
            admin_host: "admin.example.test",
        })
}
