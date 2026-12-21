use chrono::{DateTime, Utc};
use reqwest::{Client, Url, redirect::Policy};
use serde::Deserialize;
use std::{
    collections::{HashMap, VecDeque},
    sync::Mutex,
    time::{Duration, Instant},
};

#[derive(Debug, Clone, Copy)]
pub enum Status {
    Paid,
    Pending,
    Expired,
    Failed,
}

impl Status {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Paid => "PAID",
            Self::Pending => "PENDING",
            Self::Expired => "EXPIRED",
            Self::Failed => "FAILED",
        }
    }
}

#[derive(Deserialize)]
pub struct RemoteInvoice {
    pub id: String,
    pub external_id: String,
    pub livemode: bool,
    pub currency: String,
    pub status: String,
    pub payment_method: Option<String>,
    pub amount: i32,
    pub fee: i32,
    pub net: i32,
    pub fee_bearer: String,
    pub expires_at: DateTime<Utc>,
    pub payment: Option<serde_json::Value>,
    pub instructions: Option<serde_json::Value>,
    pub paid_at: Option<DateTime<Utc>>,
}

impl RemoteInvoice {
    pub fn status(&self) -> Option<Status> {
        match self.status.as_str() {
            "succeeded" => Some(Status::Paid),
            "pending" => Some(Status::Pending),
            "expired" => Some(Status::Expired),
            "failed" | "canceled" => Some(Status::Failed),
            _ => None,
        }
    }
}

#[derive(Debug)]
pub struct ProviderError {
    pub code: &'static str,
    pub request_id: Option<String>,
}

impl ProviderError {
    fn named(code: &'static str) -> Self {
        Self {
            code,
            request_id: None,
        }
    }
}

#[derive(Default)]
struct Budget {
    recent: VecDeque<Instant>,
    per_invoice: HashMap<String, Instant>,
    pause_until: Option<Instant>,
}

pub struct Fintar {
    api: Url,
    key: String,
    client: Client,
    budget: Mutex<Budget>,
}

impl Fintar {
    pub fn live(&self) -> bool {
        self.key.starts_with("ft_live_")
    }
    pub fn configured(key: String, live: bool) -> crate::Result<Self> {
        if !key
            .strip_prefix(if live { "ft_live_" } else { "ft_test_" })
            .is_some_and(|tail| {
                !tail.is_empty()
                    && tail
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b))
            })
        {
            return Err(crate::invalid("Mode dan kunci Fintar tidak sesuai").into());
        }
        Self::new(Url::parse("https://api.fintar.id/v1/transactions/")?, key)
    }

    pub fn fixture(port: u16) -> Result<Self, Box<dyn std::error::Error>> {
        let api = Url::parse(&format!("http://127.0.0.1:{port}/v1/transactions/"))?;
        Self::new(api, "ft_test_fixture".into())
    }

    fn new(api: Url, key: String) -> crate::Result<Self> {
        Ok(Self {
            api,
            key,
            client: Client::builder()
                .timeout(Duration::from_secs(12))
                .redirect(Policy::none())
                .no_proxy()
                .build()?,
            budget: Mutex::new(Budget::default()),
        })
    }

    pub async fn read(&self, reference: &str) -> Result<RemoteInvoice, ProviderError> {
        if !reference.strip_prefix("payreq_").is_some_and(|s| {
            !s.is_empty()
                && s.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b))
        }) {
            return Err(ProviderError::named("invalid_reference"));
        }
        let url = self
            .api
            .join(reference)
            .map_err(|_| ProviderError::named("invalid_reference"))?;
        self.request(reference, self.client.get(url)).await
    }

    pub async fn create(
        &self,
        id: &str,
        body: &serde_json::Value,
    ) -> Result<RemoteInvoice, ProviderError> {
        self.request(
            id,
            self.client
                .post(self.api.as_str().trim_end_matches('/'))
                .header("Idempotency-Key", id)
                .json(body),
        )
        .await
    }

    pub async fn methods(&self) -> Result<serde_json::Value, ProviderError> {
        let url = self
            .api
            .join("../payment_methods")
            .map_err(|_| ProviderError::named("invalid_reference"))?;
        self.request("catalog", self.client.get(url)).await
    }

    async fn request<T: serde::de::DeserializeOwned>(
        &self,
        reference: &str,
        request: reqwest::RequestBuilder,
    ) -> Result<T, ProviderError> {
        {
            let mut budget = self
                .budget
                .lock()
                .map_err(|_| ProviderError::named("budget"))?;
            let now = Instant::now();
            while budget
                .recent
                .front()
                .is_some_and(|&t| now.duration_since(t) >= Duration::from_secs(60))
            {
                budget.recent.pop_front();
            }
            budget.per_invoice.retain(|_, until| *until > now);
            if budget.recent.len() >= 300
                || budget.per_invoice.contains_key(reference)
                || budget.pause_until.is_some_and(|t| t > now)
            {
                return Err(ProviderError::named("rate_limited"));
            }
            budget.recent.push_back(now);
            budget
                .per_invoice
                .insert(reference.into(), now + Duration::from_secs(1));
        }
        let mut response = request
            .bearer_auth(&self.key)
            .send()
            .await
            .map_err(|_| ProviderError::named("network"))?;
        let status = response.status();
        if status.as_u16() == 429 {
            let retry_after = response
                .headers()
                .get(reqwest::header::RETRY_AFTER)
                .and_then(|v| v.to_str().ok())
                .and_then(|v| v.parse::<u64>().ok())
                .filter(|v| *v > 0);
            let now = Instant::now();
            let mut budget = self
                .budget
                .lock()
                .map_err(|_| ProviderError::named("budget"))?;
            if let Some(t) = retry_after {
                budget
                    .per_invoice
                    .insert(reference.into(), now + Duration::from_secs(t.min(86_400)));
            } else {
                budget.pause_until = Some(now + Duration::from_secs(1));
            }
        }
        let mut body = Vec::new();
        while let Some(chunk) = response
            .chunk()
            .await
            .map_err(|_| ProviderError::named("network"))?
        {
            if body.len() + chunk.len() > 128 * 1024 {
                return Err(ProviderError::named("response_too_large"));
            }
            body.extend_from_slice(&chunk);
        }
        if !status.is_success() {
            let request_id = serde_json::from_slice::<serde_json::Value>(&body)
                .ok()
                .and_then(|value| {
                    value["error"]["request_id"]
                        .as_str()
                        .filter(|s| {
                            s.starts_with("req_")
                                && s.len() <= 100
                                && s.bytes()
                                    .all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b))
                        })
                        .map(str::to_owned)
                });
            return Err(ProviderError {
                code: match status.as_u16() {
                    429 => "rate_limited",
                    403 if serde_json::from_slice::<serde_json::Value>(&body).is_ok_and(|v| {
                        v["error"]["code"] == "verification_required"
                            || v["code"] == "verification_required"
                            || v["error"] == "verification_required"
                    }) =>
                    {
                        "verification_required"
                    }
                    401 | 403 => "unauthorized",
                    500 | 502 | 503 | 504 => "upstream",
                    _ => "rejected",
                },
                request_id,
            });
        }
        serde_json::from_slice(&body).map_err(|_| ProviderError::named("invalid_response"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn mode_is_explicit() {
        assert!(Fintar::configured("ft_test_demo".into(), true).is_err());
        assert!(Fintar::configured("ft_live_demo".into(), false).is_err());
        assert!(
            Fintar::configured("ft_live_demo".into(), true)
                .unwrap()
                .live()
        );
    }
}
