use axum::{
    extract::{ConnectInfo, Extension, Request, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::json;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const SESSION_COOKIE: &str = "veriknot_session";
const SESSION_MAX_AGE_SECS: u64 = 30 * 24 * 60 * 60;
const LOGIN_WINDOW: Duration = Duration::from_secs(60);
const LOGIN_MAX_FAILURES: usize = 5;
const MAX_TRACKED_IPS: usize = 1024;

/// Shared admin-token authentication state.
///
/// When no token is configured, authentication is disabled and every request is allowed.
pub struct AuthState {
    token_digest: Option<[u8; 32]>,
    session_value: Option<String>,
    cookie_secure: bool,
    failures: Mutex<HashMap<String, Vec<Instant>>>,
}

fn digest(input: &str) -> [u8; 32] {
    Sha256::digest(input.as_bytes()).into()
}

fn ct_eq(a: &[u8; 32], b: &[u8; 32]) -> bool {
    a.iter().zip(b.iter()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

fn to_hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

impl AuthState {
    pub fn with_options(token: Option<String>, cookie_secure: bool) -> Self {
        let token = token.map(|t| t.trim().to_string()).filter(|t| !t.is_empty());
        let session_value = token
            .as_deref()
            .map(|t| to_hex(&digest(&format!("veriknot-session:{t}"))));
        Self {
            token_digest: token.as_deref().map(digest),
            session_value,
            cookie_secure,
            failures: Mutex::new(HashMap::new()),
        }
    }

    pub fn required(&self) -> bool {
        self.token_digest.is_some()
    }

    fn token_matches(&self, candidate: &str) -> bool {
        self.token_digest
            .as_ref()
            .is_some_and(|expected| ct_eq(expected, &digest(candidate)))
    }

    fn session_matches(&self, candidate: &str) -> bool {
        self.session_value
            .as_deref()
            .is_some_and(|expected| ct_eq(&digest(expected), &digest(candidate)))
    }

    /// True when auth is disabled, or the request carries a valid bearer token or session cookie.
    pub fn is_authenticated(&self, headers: &HeaderMap) -> bool {
        if !self.required() {
            return true;
        }
        if let Some(value) = headers
            .get(header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
        {
            let mut parts = value.splitn(2, ' ');
            if parts
                .next()
                .is_some_and(|scheme| scheme.eq_ignore_ascii_case("bearer"))
                && parts.next().is_some_and(|tok| self.token_matches(tok.trim()))
            {
                return true;
            }
        }
        let prefix = format!("{SESSION_COOKIE}=");
        headers
            .get_all(header::COOKIE)
            .iter()
            .filter_map(|v| v.to_str().ok())
            .flat_map(|raw| raw.split(';'))
            .filter_map(|pair| pair.trim().strip_prefix(prefix.as_str()))
            .any(|cookie| self.session_matches(cookie))
    }

    fn login_locked(&self, key: &str) -> bool {
        let mut failures = self.failures.lock().unwrap_or_else(|e| e.into_inner());
        failures.retain(|_, list| {
            list.retain(|t| t.elapsed() < LOGIN_WINDOW);
            !list.is_empty()
        });
        failures
            .get(key)
            .is_some_and(|list| list.len() >= LOGIN_MAX_FAILURES)
    }

    fn record_failure(&self, key: &str) {
        let mut failures = self.failures.lock().unwrap_or_else(|e| e.into_inner());
        failures.retain(|_, list| {
            list.retain(|t| t.elapsed() < LOGIN_WINDOW);
            !list.is_empty()
        });
        if failures.len() >= MAX_TRACKED_IPS && !failures.contains_key(key) {
            failures.clear();
        }
        failures
            .entry(key.to_string())
            .or_default()
            .push(Instant::now());
    }
}

fn client_ip_key(headers: &HeaderMap, conn: Option<Extension<ConnectInfo<SocketAddr>>>) -> String {
    if let Some(xff) = headers.get("x-forwarded-for").and_then(|v| v.to_str().ok()) {
        if let Some(first) = xff.split(',').next().map(str::trim).filter(|s| !s.is_empty()) {
            return first.to_string();
        }
    }
    conn.map(|Extension(c)| c.0.ip().to_string())
        .unwrap_or_else(|| "unknown".to_string())
}

fn is_public(path: &str) -> bool {
    matches!(path, "/api/v1/health" | "/api/v1/status") || path.starts_with("/api/v1/auth/")
}

/// Middleware guarding `/api/*` (except health, public status, and auth) and `/metrics`.
pub async fn require_auth(
    State(auth): State<Arc<AuthState>>,
    req: Request,
    next: Next,
) -> Response {
    let path = req.uri().path();
    let guarded = (path.starts_with("/api/") && !is_public(path)) || path == "/metrics";
    if !auth.required() || !guarded {
        return next.run(req).await;
    }
    if auth.is_authenticated(req.headers()) {
        return next.run(req).await;
    }
    (
        StatusCode::UNAUTHORIZED,
        [(header::WWW_AUTHENTICATE, "Bearer")],
        "Authentication required",
    )
        .into_response()
}

#[derive(Debug, Deserialize)]
struct LoginRequest {
    token: String,
}

async fn auth_status(State(auth): State<Arc<AuthState>>, headers: HeaderMap) -> Response {
    Json(json!({
        "auth_required": auth.required(),
        "authenticated": auth.is_authenticated(&headers),
    }))
    .into_response()
}

fn with_cookie(mut resp: Response, cookie: &str) -> Response {
    if let Ok(value) = HeaderValue::from_str(cookie) {
        resp.headers_mut().append(header::SET_COOKIE, value);
    }
    resp
}

async fn login(
    State(auth): State<Arc<AuthState>>,
    headers: HeaderMap,
    conn: Option<Extension<ConnectInfo<SocketAddr>>>,
    Json(req): Json<LoginRequest>,
) -> Response {
    let Some(session) = auth.session_value.clone() else {
        return Json(json!({ "ok": true, "auth_required": false })).into_response();
    };
    let ip_key = client_ip_key(&headers, conn);
    if auth.login_locked(&ip_key) {
        return (
            StatusCode::TOO_MANY_REQUESTS,
            "Too many failed login attempts. Try again in a minute.",
        )
            .into_response();
    }
    if !auth.token_matches(req.token.trim()) {
        auth.record_failure(&ip_key);
        return (StatusCode::UNAUTHORIZED, "Invalid token").into_response();
    }
    let secure_attr = if auth.cookie_secure { "; Secure" } else { "" };
    let cookie = format!(
        "{SESSION_COOKIE}={session}; HttpOnly; SameSite=Strict{secure_attr}; Path=/; Max-Age={SESSION_MAX_AGE_SECS}"
    );
    with_cookie(Json(json!({ "ok": true })).into_response(), &cookie)
}

async fn logout(State(auth): State<Arc<AuthState>>) -> Response {
    let secure_attr = if auth.cookie_secure { "; Secure" } else { "" };
    let cookie =
        format!("{SESSION_COOKIE}=; HttpOnly; SameSite=Strict{secure_attr}; Path=/; Max-Age=0");
    with_cookie(Json(json!({ "ok": true })).into_response(), &cookie)
}

/// Routes for `/api/v1/auth/*` (status, login, logout).
pub fn routes(auth: Arc<AuthState>) -> Router {
    Router::new()
        .route("/api/v1/auth/status", get(auth_status))
        .route("/api/v1/auth/login", post(login))
        .route("/api/v1/auth/logout", post(logout))
        .with_state(auth)
}
