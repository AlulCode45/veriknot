use anyhow::Result;
use axum::{
    extract::{Path, Query, State},
    http::{header, StatusCode, Uri},
    response::{
        sse::{Event, KeepAlive, Sse},
        IntoResponse, Response,
    },
    routing::{delete, get, post},
    Json, Router,
};
use rust_embed::RustEmbed;
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::convert::Infallible;
use std::net::SocketAddr;
use std::sync::Arc;
use tokio::net::TcpListener;
use tokio_stream::wrappers::UnboundedReceiverStream;
use tower_http::cors::CorsLayer;
use veriknot_core::{
    import_curl, import_openapi, parse_flow_yaml, validate_flow, RunEvent,
};
use veriknot_scheduler::Scheduler;
use veriknot_storage::Storage;

#[derive(RustEmbed)]
#[folder = "../../web/dist"]
struct WebAssets;

#[derive(Clone)]
pub struct AppState {
    pub storage: Arc<Storage>,
    pub scheduler: Arc<Scheduler>,
}

#[derive(Debug, Deserialize)]
struct SaveFlowRequest {
    dsl_yaml: String,
    #[serde(default = "default_true")]
    enabled: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Deserialize)]
struct ListRunsQuery {
    #[serde(default = "default_limit")]
    limit: i64,
}

fn default_limit() -> i64 {
    20
}

#[derive(Debug, Deserialize)]
struct MetricsQuery {
    #[serde(default = "default_hours")]
    hours: i64,
}

#[derive(Debug, Deserialize)]
struct ImportFlowRequest {
    format: String,
    content: String,
}

fn default_hours() -> i64 {
    24
}

#[derive(Debug, Deserialize)]
struct SaveAlertChannelRequest {
    id: String,
    name: String,
    channel_type: String,
    config_json: Value,
    #[serde(default = "default_true")]
    enabled: bool,
}

#[derive(Debug, Deserialize)]
struct SaveAlertRuleRequest {
    id: String,
    flow_id: String,
    channel_id: String,
    #[serde(default = "default_threshold")]
    consecutive_failures_threshold: i64,
    #[serde(default = "default_true")]
    enabled: bool,
}

#[derive(Debug, Deserialize)]
struct SaveEnvironmentRequest {
    name: String,
    #[serde(default)]
    variables: HashMap<String, String>,
    #[serde(default)]
    secrets_patch: HashMap<String, Option<String>>,
    #[serde(default)]
    is_default: bool,
}

fn default_threshold() -> i64 {
    1
}

type ApiError = (StatusCode, String);

fn internal_err(err: anyhow::Error) -> ApiError {
    (StatusCode::INTERNAL_SERVER_ERROR, err.to_string())
}

async fn health() -> Json<Value> {
    Json(json!({
        "status": "ok",
        "service": "veriknot",
        "version": env!("CARGO_PKG_VERSION"),
    }))
}

async fn list_templates() -> Json<Value> {
    Json(serde_json::to_value(veriknot_core::builtin_templates()).unwrap())
}

async fn get_public_status(
    State(state): State<AppState>,
    Query(q): Query<MetricsQuery>,
) -> Result<Json<Value>, ApiError> {
    let summary = state
        .storage
        .get_public_status(q.hours.clamp(1, 24 * 90), 30)
        .await
        .map_err(internal_err)?;
    Ok(Json(serde_json::to_value(summary).unwrap()))
}

async fn import_flow(Json(req): Json<ImportFlowRequest>) -> Result<Json<Value>, ApiError> {
    let spec = match req.format.trim().to_ascii_lowercase().as_str() {
        "curl" => import_curl(&req.content)
            .map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))?,
        "openapi" => import_openapi(&req.content, 20)
            .map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))?,
        other => {
            return Err((
                StatusCode::BAD_REQUEST,
                format!("Unsupported import format '{other}'. Use 'curl' or 'openapi'."),
            ));
        }
    };
    validate_flow(&spec).map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))?;
    let dsl_yaml = serde_yaml::to_string(&spec).map_err(|e| internal_err(e.into()))?;
    Ok(Json(json!({ "dsl_yaml": dsl_yaml, "flow": spec })))
}

async fn list_flows(State(state): State<AppState>) -> Result<Json<Value>, ApiError> {
    let flows = state.storage.list_flows().await.map_err(internal_err)?;
    Ok(Json(serde_json::to_value(flows).unwrap()))
}

async fn save_flow(
    State(state): State<AppState>,
    Json(req): Json<SaveFlowRequest>,
) -> Result<Json<Value>, ApiError> {
    let spec = parse_flow_yaml(&req.dsl_yaml)
        .map_err(|e| (StatusCode::BAD_REQUEST, format!("Invalid YAML: {e}")))?;
    validate_flow(&spec)
        .map_err(|e| (StatusCode::BAD_REQUEST, format!("Invalid flow/DAG: {e}")))?;
    let saved = state
        .storage
        .upsert_flow(&spec, &req.dsl_yaml, req.enabled)
        .await
        .map_err(internal_err)?;
    Ok(Json(serde_json::to_value(saved).unwrap()))
}

async fn get_flow(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    let flow = state
        .storage
        .get_flow(&id)
        .await
        .map_err(internal_err)?
        .ok_or((StatusCode::NOT_FOUND, format!("Flow '{id}' not found")))?;
    Ok(Json(serde_json::to_value(flow).unwrap()))
}

async fn delete_flow(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    let deleted = state.storage.delete_flow(&id).await.map_err(internal_err)?;
    Ok(Json(json!({ "deleted": deleted })))
}

async fn run_flow(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    let res = state
        .scheduler
        .run_once_for_flow(&id, "manual", HashMap::new(), HashMap::new())
        .await
        .map_err(internal_err)?
        .ok_or((
            StatusCode::CONFLICT,
            format!("Flow '{id}' is already running (overlap_policy=skip_if_running)"),
        ))?;
    Ok(Json(serde_json::to_value(res).unwrap()))
}

async fn run_flow_stream(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Sse<axum::response::sse::KeepAliveStream<UnboundedReceiverStream<Result<Event, Infallible>>>> {
    let (tx, rx) = tokio::sync::mpsc::unbounded_channel::<Result<Event, Infallible>>();
    let (ev_tx, mut ev_rx) = tokio::sync::mpsc::unbounded_channel::<RunEvent>();

    let forward_tx = tx.clone();
    let forward_handle = tokio::spawn(async move {
        let mut finished_event: Option<RunEvent> = None;
        while let Some(ev) = ev_rx.recv().await {
            if matches!(ev, RunEvent::RunFinished { .. }) {
                finished_event = Some(ev);
                continue;
            }
            if let Ok(data) = serde_json::to_string(&ev) {
                if forward_tx.send(Ok(Event::default().data(data))).is_err() {
                    break;
                }
            }
        }
        finished_event
    });

    tokio::spawn(async move {
        let res = state
            .scheduler
            .run_once_for_flow_with_events(
                &id,
                "manual",
                HashMap::new(),
                HashMap::new(),
                Some(ev_tx),
            )
            .await;
        let finished_event = forward_handle.await.ok().flatten();
        match res {
            Ok(Some(_)) => {
                if let Some(ev) = finished_event {
                    if let Ok(data) = serde_json::to_string(&ev) {
                        let _ = tx.send(Ok(Event::default().data(data)));
                    }
                }
            }
            Ok(None) => {
                let msg =
                    json!({ "message": format!("Flow '{id}' is already running") }).to_string();
                let _ = tx.send(Ok(Event::default().event("run_error").data(msg)));
            }
            Err(err) => {
                let msg = json!({ "message": err.to_string() }).to_string();
                let _ = tx.send(Ok(Event::default().event("run_error").data(msg)));
            }
        }
    });

    Sse::new(UnboundedReceiverStream::new(rx)).keep_alive(KeepAlive::default())
}

async fn get_flow_metrics(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Query(q): Query<MetricsQuery>,
) -> Result<Json<Value>, ApiError> {
    let metrics = state
        .storage
        .get_flow_metrics(&id, q.hours.clamp(1, 24 * 90))
        .await
        .map_err(internal_err)?;
    Ok(Json(serde_json::to_value(metrics).unwrap()))
}

async fn list_runs(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Query(q): Query<ListRunsQuery>,
) -> Result<Json<Value>, ApiError> {
    let runs = state
        .storage
        .list_runs(&id, q.limit.clamp(1, 200))
        .await
        .map_err(internal_err)?;
    Ok(Json(serde_json::to_value(runs).unwrap()))
}

async fn get_run(
    State(state): State<AppState>,
    Path(run_id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    let run = state
        .storage
        .get_run(&run_id)
        .await
        .map_err(internal_err)?
        .ok_or((StatusCode::NOT_FOUND, format!("Run '{run_id}' not found")))?;
    Ok(Json(serde_json::to_value(run).unwrap()))
}

async fn list_alert_channels(State(state): State<AppState>) -> Result<Json<Value>, ApiError> {
    let channels = state
        .storage
        .list_alert_channels()
        .await
        .map_err(internal_err)?;
    Ok(Json(serde_json::to_value(channels).unwrap()))
}

async fn save_alert_channel(
    State(state): State<AppState>,
    Json(req): Json<SaveAlertChannelRequest>,
) -> Result<Json<Value>, ApiError> {
    state
        .storage
        .upsert_alert_channel(
            &req.id,
            &req.name,
            &req.channel_type,
            &req.config_json,
            req.enabled,
        )
        .await
        .map_err(internal_err)?;
    Ok(Json(json!({ "ok": true, "id": req.id })))
}

async fn save_alert_rule(
    State(state): State<AppState>,
    Json(req): Json<SaveAlertRuleRequest>,
) -> Result<Json<Value>, ApiError> {
    state
        .storage
        .upsert_alert_rule(
            &req.id,
            &req.flow_id,
            &req.channel_id,
            req.consecutive_failures_threshold,
            req.enabled,
        )
        .await
        .map_err(internal_err)?;
    Ok(Json(json!({ "ok": true, "id": req.id })))
}

async fn list_alert_rules(State(state): State<AppState>) -> Result<Json<Value>, ApiError> {
    let rules = state.storage.list_alert_rules().await.map_err(internal_err)?;
    Ok(Json(serde_json::to_value(rules).unwrap()))
}

async fn delete_alert_channel(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    let deleted = state
        .storage
        .delete_alert_channel(&id)
        .await
        .map_err(internal_err)?;
    Ok(Json(json!({ "deleted": deleted })))
}

async fn delete_alert_rule(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    let deleted = state
        .storage
        .delete_alert_rule(&id)
        .await
        .map_err(internal_err)?;
    Ok(Json(json!({ "deleted": deleted })))
}

async fn list_environments(State(state): State<AppState>) -> Result<Json<Value>, ApiError> {
    let envs = state
        .storage
        .list_environments()
        .await
        .map_err(internal_err)?;
    Ok(Json(serde_json::to_value(envs).unwrap()))
}

async fn save_environment(
    State(state): State<AppState>,
    Json(req): Json<SaveEnvironmentRequest>,
) -> Result<Json<Value>, ApiError> {
    if req.name.trim().is_empty() {
        return Err((StatusCode::BAD_REQUEST, "Environment name cannot be empty".into()));
    }
    let saved = state
        .storage
        .upsert_environment(&req.name, &req.variables, &req.secrets_patch, req.is_default)
        .await
        .map_err(internal_err)?;
    Ok(Json(serde_json::to_value(saved).unwrap()))
}

async fn delete_environment(
    State(state): State<AppState>,
    Path(name): Path<String>,
) -> Result<Json<Value>, ApiError> {
    let deleted = state
        .storage
        .delete_environment(&name)
        .await
        .map_err(internal_err)?;
    Ok(Json(json!({ "deleted": deleted })))
}

async fn spa_handler(uri: Uri) -> Response {
    let path = uri.path().trim_start_matches('/');
    let asset = if path.is_empty() {
        WebAssets::get("index.html")
    } else {
        WebAssets::get(path).or_else(|| WebAssets::get("index.html"))
    };

    match asset {
        Some(file) => {
            let mime = if path.is_empty() || WebAssets::get(path).is_none() {
                "text/html; charset=utf-8".to_string()
            } else {
                mime_guess::from_path(path)
                    .first_or_octet_stream()
                    .to_string()
            };
            ([(header::CONTENT_TYPE, mime)], file.data).into_response()
        }
        None => (StatusCode::NOT_FOUND, "Web UI assets not found").into_response(),
    }
}

/// Build the Axum router for VeriKnot API and embedded Web UI.
pub fn build_router(state: AppState) -> Router {
    Router::new()
        .route("/api/v1/health", get(health))
        .route("/api/v1/status", get(get_public_status))
        .route("/api/v1/templates", get(list_templates))
        .route("/api/v1/import", post(import_flow))
        .route("/api/v1/flows", get(list_flows).post(save_flow))
        .route("/api/v1/flows/{id}", get(get_flow).delete(delete_flow))
        .route("/api/v1/flows/{id}/run", post(run_flow))
        .route("/api/v1/flows/{id}/run/stream", get(run_flow_stream))
        .route("/api/v1/flows/{id}/runs", get(list_runs))
        .route("/api/v1/flows/{id}/metrics", get(get_flow_metrics))
        .route("/api/v1/runs/{run_id}", get(get_run))
        .route(
            "/api/v1/alerts/channels",
            get(list_alert_channels).post(save_alert_channel),
        )
        .route("/api/v1/alerts/channels/{id}", delete(delete_alert_channel))
        .route(
            "/api/v1/alerts/rules",
            get(list_alert_rules).post(save_alert_rule),
        )
        .route("/api/v1/alerts/rules/{id}", delete(delete_alert_rule))
        .route(
            "/api/v1/environments",
            get(list_environments).post(save_environment),
        )
        .route("/api/v1/environments/{name}", delete(delete_environment))
        .fallback(spa_handler)
        .layer(CorsLayer::permissive())
        .with_state(state)
}

/// Start the HTTP server on the given socket address.
pub async fn serve(addr: SocketAddr, state: AppState) -> Result<()> {
    let listener = TcpListener::bind(addr).await?;
    tracing::info!("VeriKnot server listening on http://{}", addr);
    axum::serve(listener, build_router(state)).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use veriknot_runners::FlowExecutor;

    #[tokio::test]
    async fn api_flows_validation_run_and_embedded_spa() {
        let storage = Arc::new(Storage::in_memory().await.unwrap());
        let scheduler = Arc::new(Scheduler::new(storage.clone(), Arc::new(FlowExecutor::new()), 4));
        let state = AppState { storage, scheduler };

        // Spawn mock target + VeriKnot server
        let mock_app = Router::new().route("/ping", get(|| async { "pong" }));
        let mock_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let mock_addr = mock_listener.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(mock_listener, mock_app).await.unwrap() });

        let api_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let api_addr = api_listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(api_listener, build_router(state)).await.unwrap();
        });

        let base = format!("http://{api_addr}");
        let client = reqwest::Client::new();

        // Embedded SPA returns HTML
        let html = client.get(&base).send().await.unwrap().text().await.unwrap();
        assert!(html.contains("VeriKnot Studio"));

        // Cyclic flow rejected with 400
        let bad_yaml = r#"
schema_version: 1
id: bad
name: "Bad"
nodes:
  - id: a
    type: http_act
  - id: b
    type: http_act
edges:
  - from: a
    to: b
  - from: b
    to: a
"#;
        let bad_resp = client
            .post(format!("{base}/api/v1/flows"))
            .json(&json!({ "dsl_yaml": bad_yaml }))
            .send()
            .await
            .unwrap();
        assert_eq!(bad_resp.status(), StatusCode::BAD_REQUEST);

        // Valid flow saved & executed
        let good_yaml = format!(
            r#"
schema_version: 1
id: ping-flow
name: "Ping Flow"
nodes:
  - id: ping
    type: http_act
    config:
      method: GET
      url: "http://{mock_addr}/ping"
    assertions:
      - type: exact
        target: body
        expect: "pong"
edges: []
"#
        );
        let save_resp = client
            .post(format!("{base}/api/v1/flows"))
            .json(&json!({ "dsl_yaml": good_yaml }))
            .send()
            .await
            .unwrap();
        assert_eq!(save_resp.status(), StatusCode::OK);

        let run_resp: Value = client
            .post(format!("{base}/api/v1/flows/ping-flow/run"))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(run_resp["status"], "PASSED");
        let run_id = run_resp["run_id"].as_str().unwrap();

        let fetched: Value = client
            .get(format!("{base}/api/v1/runs/{run_id}"))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(fetched["run_id"], run_id);

        // Save default environment with encrypted secret & verify API masks secret value
        let env_saved: Value = client
            .post(format!("{base}/api/v1/environments"))
            .json(&json!({
                "name": "prod",
                "variables": { "TARGET": format!("http://{mock_addr}") },
                "secrets_patch": { "API_KEY": "super-secret-xyz" },
                "is_default": true
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(env_saved["secret_keys"], json!(["API_KEY"]));
        assert!(!env_saved.to_string().contains("super-secret-xyz"));

        // SSE stream run emits run_started, node_started, node_finished, run_finished
        let sse_body = client
            .get(format!("{base}/api/v1/flows/ping-flow/run/stream"))
            .send()
            .await
            .unwrap()
            .text()
            .await
            .unwrap();
        assert!(sse_body.contains("\"type\":\"run_started\""));
        assert!(sse_body.contains("\"type\":\"node_started\""));
        assert!(sse_body.contains("\"type\":\"node_finished\""));
        assert!(sse_body.contains("\"type\":\"run_finished\""));

        // Flow metrics reflect both runs (100% uptime over 24h)
        let metrics: Value = client
            .get(format!("{base}/api/v1/flows/ping-flow/metrics?hours=24"))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(metrics["total_runs"], 2);
        assert_eq!(metrics["passed_runs"], 2);
        assert_eq!(metrics["uptime_pct"], 100.0);

        // Built-in templates endpoint returns all 5 curated templates
        let templates: Value = client
            .get(format!("{base}/api/v1/templates"))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let arr = templates.as_array().unwrap();
        assert_eq!(arr.len(), 6);
        assert!(arr.iter().any(|t| t["id"] == "auth-chain"));
        assert!(arr.iter().any(|t| t["id"] == "graphql-ws"));
        assert!(arr.iter().any(|t| t["id"] == "browser"));

        // Public status summary
        let status_summary: Value = client
            .get(format!("{base}/api/v1/status?hours=24"))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(status_summary["overall_status"], "operational");
        assert_eq!(status_summary["flows"].as_array().unwrap().len(), 1);

        // Import cURL & OpenAPI
        let curl_imp: Value = client
            .post(format!("{base}/api/v1/import"))
            .json(&json!({
                "format": "curl",
                "content": "curl -X POST https://api.example.com/items -H 'Authorization: Bearer x' -d '{\"name\":\"widget\"}'"
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(curl_imp["flow"]["nodes"][0]["config"]["method"], "POST");
        assert!(curl_imp["dsl_yaml"].as_str().unwrap().contains("schema_version: 1"));

        let oa_imp: Value = client
            .post(format!("{base}/api/v1/import"))
            .json(&json!({
                "format": "openapi",
                "content": "openapi: 3.0.0\ninfo:\n  title: Demo\npaths:\n  /ping:\n    get:\n      responses:\n        '200':\n          description: ok\n"
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(oa_imp["flow"]["nodes"].as_array().unwrap().len(), 2);
    }
}
