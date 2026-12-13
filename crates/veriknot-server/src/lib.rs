use anyhow::Result;
use axum::{
    extract::{DefaultBodyLimit, Path, Query, State},
    http::{header, HeaderValue, Method, StatusCode, Uri},
    middleware,
    response::{
        sse::{Event, KeepAlive, Sse},
        IntoResponse, Response,
    },
    routing::{delete, get, post},
    Json, Router,
};
#[cfg(feature = "embed-ui")]
use rust_embed::RustEmbed;
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::convert::Infallible;
use std::net::SocketAddr;
use std::sync::Arc;
use tokio::net::TcpListener;
use tokio_stream::wrappers::UnboundedReceiverStream;
use tower_http::cors::{AllowOrigin, CorsLayer};
use veriknot_core::{
    import_curl, import_har, import_openapi, import_postman, parse_flow_yaml, validate_flow,
    NodeOutput, RunEvent,
};
use veriknot_scheduler::Scheduler;
use veriknot_storage::{ObservabilityConfig, StatusPageConfig, Storage};

mod auth;
mod metrics;

#[cfg(feature = "embed-ui")]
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

#[derive(Debug, Deserialize)]
struct SaveMaintenanceWindowRequest {
    id: String,
    name: String,
    #[serde(default)]
    flow_id: Option<String>,
    starts_at: String,
    ends_at: String,
    #[serde(default)]
    reason: Option<String>,
    #[serde(default = "default_true")]
    enabled: bool,
}

fn default_threshold() -> i64 {
    1
}

fn default_severity() -> String {
    "major".to_string()
}

fn default_incidents_limit() -> i64 {
    50
}

fn default_audit_limit() -> i64 {
    100
}

#[derive(Debug, Deserialize, Default)]
struct RunFlowRequest {
    #[serde(default)]
    dsl_yaml: Option<String>,
    #[serde(default)]
    pinned_outputs: HashMap<String, NodeOutput>,
    #[serde(default)]
    up_to_node: Option<String>,
}

#[derive(Debug, Deserialize, Default)]
struct RunSingleNodeRequest {
    #[serde(default)]
    dsl_yaml: Option<String>,
    #[serde(default)]
    vars: HashMap<String, String>,
}

#[derive(Debug, Deserialize)]
struct CreateIncidentRequest {
    flow_id: String,
    title: String,
    #[serde(default = "default_severity")]
    severity: String,
    message: String,
}

#[derive(Debug, Deserialize)]
struct AddIncidentUpdateRequest {
    status: String,
    message: String,
}

#[derive(Debug, Deserialize)]
struct ListIncidentsQuery {
    #[serde(default = "default_incidents_limit")]
    limit: i64,
    #[serde(default = "default_true")]
    include_resolved: bool,
}

#[derive(Debug, Deserialize)]
struct ListAuditQuery {
    #[serde(default = "default_audit_limit")]
    limit: i64,
    #[serde(default)]
    resource_type: Option<String>,
}

async fn audit(
    state: &AppState,
    action: &str,
    resource_type: &str,
    resource_id: &str,
    details: Option<Value>,
) {
    let _ = state
        .storage
        .record_audit_log(action, resource_type, resource_id, "admin", details)
        .await;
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

async fn prometheus_metrics(State(state): State<AppState>) -> Result<Response, ApiError> {
    let body = metrics::render_prometheus(&state.storage)
        .await
        .map_err(internal_err)?;
    Ok((
        [(
            header::CONTENT_TYPE,
            "text/plain; version=0.0.4; charset=utf-8",
        )],
        body,
    )
        .into_response())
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
        "postman" => import_postman(&req.content)
            .map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))?,
        "har" => import_har(&req.content, 30)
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
    audit(
        &state,
        "flow.save",
        "flow",
        &saved.id,
        Some(json!({ "name": saved.name, "enabled": saved.enabled })),
    )
    .await;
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
    if deleted {
        audit(&state, "flow.delete", "flow", &id, None).await;
    }
    Ok(Json(json!({ "deleted": deleted })))
}

async fn run_single_node(
    State(state): State<AppState>,
    Path((id, node_id)): Path<(String, String)>,
    body: Option<Json<RunSingleNodeRequest>>,
) -> Result<Json<Value>, ApiError> {
    let req = body.map(|b| b.0).unwrap_or_default();
    if let Some(ref yaml) = req.dsl_yaml {
        if !yaml.trim().is_empty() {
            let spec = parse_flow_yaml(yaml)
                .map_err(|e| (StatusCode::BAD_REQUEST, format!("Invalid YAML: {e}")))?;
            validate_flow(&spec)
                .map_err(|e| (StatusCode::BAD_REQUEST, format!("Invalid flow/DAG: {e}")))?;
        }
    }
    let res = state
        .scheduler
        .run_single_node(&id, &node_id, req.dsl_yaml.as_deref(), req.vars)
        .await
        .map_err(|e| {
            let msg = e.to_string();
            if msg.contains("not found") {
                (StatusCode::NOT_FOUND, msg)
            } else {
                (StatusCode::BAD_REQUEST, msg)
            }
        })?;
    audit(
        &state,
        "flow.run_node",
        "flow",
        &id,
        Some(json!({ "node_id": node_id, "status": res.status })),
    )
    .await;
    Ok(Json(serde_json::to_value(res).unwrap()))
}

async fn list_flow_versions(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Query(q): Query<ListRunsQuery>,
) -> Result<Json<Value>, ApiError> {
    let versions = state
        .storage
        .list_flow_versions(&id, q.limit.clamp(1, 200))
        .await
        .map_err(internal_err)?;
    Ok(Json(serde_json::to_value(versions).unwrap()))
}

async fn restore_flow_version(
    State(state): State<AppState>,
    Path((id, version_id)): Path<(String, String)>,
) -> Result<Json<Value>, ApiError> {
    let restored = state
        .storage
        .restore_flow_version(&id, &version_id)
        .await
        .map_err(internal_err)?
        .ok_or((
            StatusCode::NOT_FOUND,
            format!("Version '{version_id}' not found for flow '{id}'"),
        ))?;
    audit(
        &state,
        "flow.restore_version",
        "flow",
        &id,
        Some(json!({ "version_id": version_id })),
    )
    .await;
    Ok(Json(serde_json::to_value(restored).unwrap()))
}

async fn run_flow(
    State(state): State<AppState>,
    Path(id): Path<String>,
    body: Option<Json<RunFlowRequest>>,
) -> Result<Json<Value>, ApiError> {
    if let Some(Json(req)) = body {
        let has_interactive = !req.pinned_outputs.is_empty() || req.up_to_node.is_some();
        if let Some(ref yaml) = req.dsl_yaml {
            if !yaml.trim().is_empty() {
                let spec = parse_flow_yaml(yaml)
                    .map_err(|e| (StatusCode::BAD_REQUEST, format!("Invalid YAML: {e}")))?;
                validate_flow(&spec)
                    .map_err(|e| (StatusCode::BAD_REQUEST, format!("Invalid flow/DAG: {e}")))?;
                let res = if has_interactive {
                    state
                        .scheduler
                        .run_draft_interactive(
                            yaml,
                            req.pinned_outputs,
                            req.up_to_node.as_deref(),
                        )
                        .await
                        .map_err(internal_err)?
                } else {
                    state
                        .scheduler
                        .run_draft_yaml(yaml, "manual", HashMap::new(), HashMap::new())
                        .await
                        .map_err(internal_err)?
                };
                return Ok(Json(serde_json::to_value(res).unwrap()));
            }
        }
        if has_interactive {
            let stored = state
                .storage
                .get_flow(&id)
                .await
                .map_err(internal_err)?
                .ok_or((StatusCode::NOT_FOUND, format!("Flow '{id}' not found")))?;
            let res = state
                .scheduler
                .run_draft_interactive(
                    &stored.dsl_yaml,
                    req.pinned_outputs,
                    req.up_to_node.as_deref(),
                )
                .await
                .map_err(internal_err)?;
            return Ok(Json(serde_json::to_value(res).unwrap()));
        }
    }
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

fn sanitize_headers_for_diff(headers: &HashMap<String, String>) -> HashMap<String, String> {
    headers
        .iter()
        .map(|(k, v)| {
            let lower = k.to_ascii_lowercase();
            if matches!(
                lower.as_str(),
                "authorization" | "cookie" | "set-cookie" | "x-api-key" | "x-auth-token" | "proxy-authorization"
            ) {
                (k.clone(), "[REDACTED]".to_string())
            } else {
                (k.clone(), v.clone())
            }
        })
        .collect()
}

async fn diff_run_against_last_pass(
    State(state): State<AppState>,
    Path(run_id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    let failed_run = state
        .storage
        .get_run(&run_id)
        .await
        .map_err(internal_err)?
        .ok_or((StatusCode::NOT_FOUND, format!("Run '{run_id}' not found")))?;

    let last_pass = state
        .storage
        .get_last_passed_run(&failed_run.flow_id, failed_run.started_at)
        .await
        .map_err(internal_err)?;

    let passed_by_node: HashMap<&str, &veriknot_core::NodeExecutionResult> = last_pass
        .as_ref()
        .map(|p| p.nodes.iter().map(|n| (n.node_id.as_str(), n)).collect())
        .unwrap_or_default();

    let node_diffs: Vec<Value> = failed_run
        .nodes
        .iter()
        .map(|fn_res| {
            let pn_res = passed_by_node.get(fn_res.node_id.as_str()).copied();
            let failed_out = fn_res.output.as_ref();
            let passed_out = pn_res.and_then(|p| p.output.as_ref());
            let failed_lat = fn_res.duration_ms as i64;
            let passed_lat = pn_res.map(|p| p.duration_ms as i64);
            let latency_delta_ms = passed_lat.map(|pl| failed_lat - pl);

            json!({
                "node_id": fn_res.node_id,
                "node_type": fn_res.node_type,
                "failed_status": fn_res.status,
                "passed_status": pn_res.map(|p| p.status),
                "failed_status_code": failed_out.and_then(|o| o.status_code),
                "passed_status_code": passed_out.and_then(|o| o.status_code),
                "failed_latency_ms": fn_res.duration_ms,
                "passed_latency_ms": pn_res.map(|p| p.duration_ms),
                "latency_delta_ms": latency_delta_ms,
                "failed_headers": failed_out.map(|o| sanitize_headers_for_diff(&o.headers)).unwrap_or_default(),
                "passed_headers": passed_out.map(|o| sanitize_headers_for_diff(&o.headers)).unwrap_or_default(),
                "failed_body": failed_out.map(|o| o.body.clone()).unwrap_or_default(),
                "passed_body": passed_out.map(|o| o.body.clone()).unwrap_or_default(),
            })
        })
        .collect();

    Ok(Json(json!({
        "run_id": failed_run.run_id,
        "flow_id": failed_run.flow_id,
        "status": failed_run.status,
        "has_last_pass": last_pass.is_some(),
        "last_pass_run_id": last_pass.as_ref().map(|p| &p.run_id),
        "last_pass_started_at": last_pass.as_ref().map(|p| p.started_at),
        "nodes": node_diffs,
    })))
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
    audit(
        &state,
        "alert_channel.save",
        "alert_channel",
        &req.id,
        Some(json!({ "name": req.name, "type": req.channel_type })),
    )
    .await;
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
    audit(
        &state,
        "alert_rule.save",
        "alert_rule",
        &req.id,
        Some(json!({ "flow_id": req.flow_id, "channel_id": req.channel_id })),
    )
    .await;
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
    if deleted {
        audit(&state, "alert_channel.delete", "alert_channel", &id, None).await;
    }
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
    if deleted {
        audit(&state, "alert_rule.delete", "alert_rule", &id, None).await;
    }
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
    audit(
        &state,
        "environment.save",
        "environment",
        &req.name,
        Some(json!({ "is_default": req.is_default })),
    )
    .await;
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
    if deleted {
        audit(&state, "environment.delete", "environment", &name, None).await;
    }
    Ok(Json(json!({ "deleted": deleted })))
}

async fn list_maintenance_windows(State(state): State<AppState>) -> Result<Json<Value>, ApiError> {
    let windows = state
        .storage
        .list_maintenance_windows()
        .await
        .map_err(internal_err)?;
    Ok(Json(serde_json::to_value(windows).unwrap()))
}

async fn save_maintenance_window(
    State(state): State<AppState>,
    Json(req): Json<SaveMaintenanceWindowRequest>,
) -> Result<Json<Value>, ApiError> {
    let starts_at = chrono::DateTime::parse_from_rfc3339(&req.starts_at)
        .map_err(|e| (StatusCode::BAD_REQUEST, format!("Invalid starts_at: {e}")))?
        .with_timezone(&chrono::Utc);
    let ends_at = chrono::DateTime::parse_from_rfc3339(&req.ends_at)
        .map_err(|e| (StatusCode::BAD_REQUEST, format!("Invalid ends_at: {e}")))?
        .with_timezone(&chrono::Utc);
    if ends_at <= starts_at {
        return Err((
            StatusCode::BAD_REQUEST,
            "ends_at must be after starts_at".to_string(),
        ));
    }
    let flow_id = req
        .flow_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let reason = req
        .reason
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    state
        .storage
        .upsert_maintenance_window(
            &req.id,
            &req.name,
            flow_id,
            starts_at,
            ends_at,
            reason,
            req.enabled,
        )
        .await
        .map_err(internal_err)?;
    audit(
        &state,
        "maintenance.save",
        "maintenance",
        &req.id,
        Some(json!({ "name": req.name, "flow_id": flow_id })),
    )
    .await;
    Ok(Json(json!({ "ok": true, "id": req.id })))
}

async fn delete_maintenance_window(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    let deleted = state
        .storage
        .delete_maintenance_window(&id)
        .await
        .map_err(internal_err)?;
    if deleted {
        audit(&state, "maintenance.delete", "maintenance", &id, None).await;
    }
    Ok(Json(json!({ "deleted": deleted })))
}

async fn list_incidents(
    State(state): State<AppState>,
    Query(q): Query<ListIncidentsQuery>,
) -> Result<Json<Value>, ApiError> {
    let incidents = state
        .storage
        .list_incidents(q.limit.clamp(1, 200), q.include_resolved)
        .await
        .map_err(internal_err)?;
    Ok(Json(serde_json::to_value(incidents).unwrap()))
}

async fn create_incident(
    State(state): State<AppState>,
    Json(req): Json<CreateIncidentRequest>,
) -> Result<Json<Value>, ApiError> {
    if req.title.trim().is_empty() || req.message.trim().is_empty() {
        return Err((
            StatusCode::BAD_REQUEST,
            "Incident title and message are required".into(),
        ));
    }
    if state
        .storage
        .get_flow(&req.flow_id)
        .await
        .map_err(internal_err)?
        .is_none()
    {
        return Err((
            StatusCode::NOT_FOUND,
            format!("Flow '{}' not found", req.flow_id),
        ));
    }
    let inc = state
        .storage
        .create_incident(
            &req.flow_id,
            req.title.trim(),
            &req.severity,
            req.message.trim(),
        )
        .await
        .map_err(internal_err)?;
    audit(
        &state,
        "incident.create",
        "incident",
        &inc.id,
        Some(json!({ "flow_id": inc.flow_id, "severity": inc.severity })),
    )
    .await;
    Ok(Json(serde_json::to_value(inc).unwrap()))
}

async fn add_incident_update(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(req): Json<AddIncidentUpdateRequest>,
) -> Result<Json<Value>, ApiError> {
    if req.message.trim().is_empty() {
        return Err((StatusCode::BAD_REQUEST, "Update message is required".into()));
    }
    let inc = state
        .storage
        .add_incident_update(&id, &req.status, req.message.trim())
        .await
        .map_err(internal_err)?
        .ok_or((StatusCode::NOT_FOUND, format!("Incident '{id}' not found")))?;
    audit(
        &state,
        "incident.update",
        "incident",
        &id,
        Some(json!({ "status": inc.status })),
    )
    .await;
    Ok(Json(serde_json::to_value(inc).unwrap()))
}

async fn delete_incident(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    let deleted = state.storage.delete_incident(&id).await.map_err(internal_err)?;
    if deleted {
        audit(&state, "incident.delete", "incident", &id, None).await;
    }
    Ok(Json(json!({ "deleted": deleted })))
}

async fn get_status_config(State(state): State<AppState>) -> Result<Json<Value>, ApiError> {
    let cfg = state
        .storage
        .get_status_page_config()
        .await
        .map_err(internal_err)?;
    Ok(Json(serde_json::to_value(cfg).unwrap()))
}

async fn save_status_config(
    State(state): State<AppState>,
    Json(mut cfg): Json<StatusPageConfig>,
) -> Result<Json<Value>, ApiError> {
    if cfg.title.trim().is_empty() {
        cfg.title = "VeriKnot Status".to_string();
    }
    cfg.logo_url = cfg
        .logo_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from);
    if let Some(ref url) = cfg.logo_url {
        if !url.starts_with("https://") && !url.starts_with("http://") {
            return Err((
                StatusCode::BAD_REQUEST,
                "logo_url must start with http:// or https://".into(),
            ));
        }
    }
    state
        .storage
        .save_status_page_config(&cfg)
        .await
        .map_err(internal_err)?;
    audit(
        &state,
        "status_config.save",
        "status_config",
        "status_page",
        Some(json!({ "title": cfg.title, "show_incidents": cfg.show_incidents })),
    )
    .await;
    Ok(Json(serde_json::to_value(cfg).unwrap()))
}

async fn list_audit_logs(
    State(state): State<AppState>,
    Query(q): Query<ListAuditQuery>,
) -> Result<Json<Value>, ApiError> {
    let logs = state
        .storage
        .list_audit_logs(q.limit.clamp(1, 500), q.resource_type.as_deref())
        .await
        .map_err(internal_err)?;
    Ok(Json(serde_json::to_value(logs).unwrap()))
}

async fn get_observability_config(State(state): State<AppState>) -> Result<Json<Value>, ApiError> {
    let cfg = state
        .storage
        .get_observability_config()
        .await
        .map_err(internal_err)?;
    Ok(Json(serde_json::to_value(cfg).unwrap()))
}

async fn save_observability_config(
    State(state): State<AppState>,
    Json(mut cfg): Json<ObservabilityConfig>,
) -> Result<Json<Value>, ApiError> {
    cfg.trace_url_template = cfg
        .trace_url_template
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from);
    if let Some(ref tpl) = cfg.trace_url_template {
        if !tpl.starts_with("http://") && !tpl.starts_with("https://") {
            return Err((
                StatusCode::BAD_REQUEST,
                "trace_url_template must start with http:// or https://".into(),
            ));
        }
    }
    state
        .storage
        .save_observability_config(&cfg)
        .await
        .map_err(internal_err)?;
    audit(
        &state,
        "observability_config.save",
        "observability_config",
        "observability",
        Some(json!({ "has_template": cfg.trace_url_template.is_some() })),
    )
    .await;
    Ok(Json(serde_json::to_value(cfg).unwrap()))
}

#[derive(Debug, Deserialize)]
struct CreateHeartbeatRequest {
    name: String,
    expected_interval_secs: i64,
    #[serde(default = "default_grace_period")]
    grace_period_secs: i64,
    #[serde(default)]
    notify_channels: Vec<String>,
}

fn default_grace_period() -> i64 {
    60
}

async fn list_heartbeats(State(state): State<AppState>) -> Result<Json<Value>, ApiError> {
    let items = state.storage.list_heartbeats().await.map_err(internal_err)?;
    Ok(Json(serde_json::to_value(items).unwrap()))
}

async fn create_heartbeat(
    State(state): State<AppState>,
    Json(req): Json<CreateHeartbeatRequest>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    if req.name.trim().is_empty() {
        return Err((
            StatusCode::BAD_REQUEST,
            "Heartbeat name cannot be empty".into(),
        ));
    }
    let hb = state
        .storage
        .create_heartbeat(
            &req.name,
            req.expected_interval_secs,
            req.grace_period_secs,
            req.notify_channels,
        )
        .await
        .map_err(internal_err)?;
    Ok((StatusCode::CREATED, Json(serde_json::to_value(hb).unwrap())))
}

async fn delete_heartbeat(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    if state.storage.delete_heartbeat(&id).await.map_err(internal_err)? {
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err((
            StatusCode::NOT_FOUND,
            format!("Heartbeat '{id}' not found"),
        ))
    }
}

async fn ping_heartbeat(
    State(state): State<AppState>,
    Path(token): Path<String>,
) -> Result<Json<Value>, ApiError> {
    let Some((hb, recovered)) = state
        .storage
        .ping_heartbeat_by_token(&token)
        .await
        .map_err(internal_err)?
    else {
        return Err((StatusCode::NOT_FOUND, "Unknown heartbeat token".into()));
    };
    if recovered {
        let storage = state.storage.clone();
        let hb_clone = hb.clone();
        tokio::spawn(async move {
            let summary = format!("Heartbeat '{}' recovered on passive ping", hb_clone.name);
            let _ = veriknot_scheduler::notify_heartbeat_event(
                &storage,
                &hb_clone,
                veriknot_scheduler::AlertEventType::Recovery,
                summary,
            )
            .await;
        });
    }
    Ok(Json(json!({
        "ok": true,
        "id": hb.id,
        "status": hb.status,
        "recovered": recovered,
        "last_ping_at": hb.last_ping_at,
    })))
}

#[cfg(feature = "embed-ui")]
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

#[cfg(not(feature = "embed-ui"))]
async fn spa_handler(_uri: Uri) -> Response {
    (
        StatusCode::NOT_FOUND,
        "Web UI is not embedded in this build (compiled without `embed-ui` feature)",
    )
        .into_response()
}

/// Runtime security options for the HTTP server.
#[derive(Debug, Clone, Default)]
pub struct ServerOptions {
    /// When set, every `/api/*` route except health, public status, and auth requires this token
    /// (as `Authorization: Bearer <token>` or the session cookie issued by `/api/v1/auth/login`).
    pub admin_token: Option<String>,
    /// Origins allowed for cross-origin API access. Empty means same-origin only (no CORS headers).
    pub cors_origins: Vec<String>,
    /// Emit `Secure` attribute on session cookies (recommended behind HTTPS reverse proxies).
    pub cookie_secure: bool,
    /// Trusted reverse-proxy IPs/CIDRs whose `X-Forwarded-For` header may be used for rate limiting.
    pub trusted_proxies: Vec<String>,
}

fn cors_layer(origins: &[String]) -> Option<CorsLayer> {
    let parsed: Vec<HeaderValue> = origins
        .iter()
        .filter_map(|o| HeaderValue::from_str(o.trim().trim_end_matches('/')).ok())
        .collect();
    if parsed.is_empty() {
        return None;
    }
    Some(
        CorsLayer::new()
            .allow_origin(AllowOrigin::list(parsed))
            .allow_methods([Method::GET, Method::POST, Method::DELETE, Method::OPTIONS])
            .allow_headers([header::CONTENT_TYPE, header::AUTHORIZATION]),
    )
}

/// Build the Axum router with authentication disabled and no CORS (same-origin only).
pub fn build_router(state: AppState) -> Router {
    build_router_with_options(state, ServerOptions::default())
}

/// Build the Axum router for VeriKnot API and embedded Web UI.
pub fn build_router_with_options(state: AppState, opts: ServerOptions) -> Router {
    let api = Router::new()
        .route("/api/v1/health", get(health))
        .route("/metrics", get(prometheus_metrics))
        .route("/api/v1/status", get(get_public_status))
        .route("/api/v1/status/config", get(get_status_config).post(save_status_config))
        .route(
            "/api/v1/observability/config",
            get(get_observability_config).post(save_observability_config),
        )
        .route("/api/v1/templates", get(list_templates))
        .route(
            "/api/v1/import",
            post(import_flow).layer(DefaultBodyLimit::max(2 * 1024 * 1024)),
        )
        .route("/api/v1/flows", get(list_flows).post(save_flow))
        .route("/api/v1/flows/{id}", get(get_flow).delete(delete_flow))
        .route(
            "/api/v1/flows/{id}/run",
            post(run_flow).layer(DefaultBodyLimit::max(512 * 1024)),
        )
        .route(
            "/api/v1/flows/{id}/nodes/{node_id}/run",
            post(run_single_node).layer(DefaultBodyLimit::max(512 * 1024)),
        )
        .route("/api/v1/flows/{id}/run/stream", get(run_flow_stream))
        .route("/api/v1/flows/{id}/runs", get(list_runs))
        .route("/api/v1/flows/{id}/metrics", get(get_flow_metrics))
        .route("/api/v1/flows/{id}/versions", get(list_flow_versions))
        .route(
            "/api/v1/flows/{id}/versions/{version_id}/restore",
            post(restore_flow_version),
        )
        .route("/api/v1/runs/{run_id}", get(get_run))
        .route(
            "/api/v1/runs/{run_id}/diff-last-pass",
            get(diff_run_against_last_pass),
        )
        .route("/api/v1/incidents", get(list_incidents).post(create_incident))
        .route("/api/v1/incidents/{id}", delete(delete_incident))
        .route("/api/v1/incidents/{id}/updates", post(add_incident_update))
        .route("/api/v1/audit", get(list_audit_logs))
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
        .route(
            "/api/v1/maintenance",
            get(list_maintenance_windows).post(save_maintenance_window),
        )
        .route("/api/v1/maintenance/{id}", delete(delete_maintenance_window))
        .route("/api/v1/heartbeats", get(list_heartbeats).post(create_heartbeat))
        .route("/api/v1/heartbeats/{id}", delete(delete_heartbeat))
        .route("/hb/{token}", get(ping_heartbeat).post(ping_heartbeat))
        .fallback(spa_handler)
        .with_state(state);

    let auth_state = std::sync::Arc::new(
        auth::AuthState::with_options(opts.admin_token, opts.cookie_secure)
            .with_trusted_proxies(&opts.trusted_proxies),
    );
    let router = api
        .merge(auth::routes(auth_state.clone()))
        .layer(middleware::from_fn_with_state(auth_state, auth::require_auth));
    match cors_layer(&opts.cors_origins) {
        Some(cors) => router.layer(cors),
        None => router,
    }
}

/// Start the HTTP server on the given socket address (authentication disabled).
pub async fn serve(addr: SocketAddr, state: AppState) -> Result<()> {
    serve_with_options(addr, state, ServerOptions::default()).await
}

/// Start the HTTP server with explicit security options.
pub async fn serve_with_options(
    addr: SocketAddr,
    state: AppState,
    opts: ServerOptions,
) -> Result<()> {
    let listener = TcpListener::bind(addr).await?;
    tracing::info!("VeriKnot server listening on http://{}", addr);
    axum::serve(
        listener,
        build_router_with_options(state, opts).into_make_service_with_connect_info::<SocketAddr>(),
    )
    .await?;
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

        // Embedded SPA returns HTML when `embed-ui` is enabled, or 404 fallback otherwise
        let spa_resp = client.get(&base).send().await.unwrap();
        #[cfg(feature = "embed-ui")]
        {
            assert_eq!(spa_resp.status(), StatusCode::OK);
            let html = spa_resp.text().await.unwrap();
            assert!(html.contains("VeriKnot Studio"));
        }
        #[cfg(not(feature = "embed-ui"))]
        {
            assert_eq!(spa_resp.status(), StatusCode::NOT_FOUND);
            let body = spa_resp.text().await.unwrap();
            assert!(body.contains("embed-ui"));
        }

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

        // Maintenance window CRUD
        let mw_now = chrono::Utc::now();
        let mw_save = client
            .post(format!("{base}/api/v1/maintenance"))
            .json(&json!({
                "id": "mw-api-1",
                "name": "Deploy Window",
                "flow_id": "ping-flow",
                "starts_at": (mw_now - chrono::Duration::minutes(5)).to_rfc3339(),
                "ends_at": (mw_now + chrono::Duration::minutes(15)).to_rfc3339(),
                "reason": "Release",
                "enabled": true
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(mw_save.status(), StatusCode::OK);
        let mw_list: Value = client
            .get(format!("{base}/api/v1/maintenance"))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(mw_list.as_array().unwrap().len(), 1);
        let mw_del = client
            .delete(format!("{base}/api/v1/maintenance/mw-api-1"))
            .send()
            .await
            .unwrap();
        assert_eq!(mw_del.status(), StatusCode::OK);

        // Prometheus /metrics endpoint
        let prom_resp = client.get(format!("{base}/metrics")).send().await.unwrap();
        assert_eq!(prom_resp.status(), StatusCode::OK);
        let prom_body = prom_resp.text().await.unwrap();
        assert!(prom_body.contains("veriknot_flow_up{flow_id=\"ping-flow\""));
        assert!(prom_body.contains("veriknot_flow_uptime_ratio_24h{flow_id=\"ping-flow\""));
    }

    #[tokio::test]
    async fn admin_token_guards_api_and_cors_is_opt_in() {
        let storage = Arc::new(Storage::in_memory().await.unwrap());
        let scheduler = Arc::new(Scheduler::new(storage.clone(), Arc::new(FlowExecutor::new()), 4));
        let state = AppState { storage, scheduler };
        let opts = ServerOptions {
            admin_token: Some("s3cret-token".to_string()),
            cors_origins: vec!["https://studio.example.com".to_string()],
            cookie_secure: false,
            ..Default::default()
        };

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, build_router_with_options(state, opts))
                .await
                .unwrap();
        });
        let base = format!("http://{addr}");
        let client = reqwest::Client::new();

        // Protected routes reject anonymous callers; public ones stay open.
        let denied = client.get(format!("{base}/api/v1/flows")).send().await.unwrap();
        assert_eq!(denied.status(), StatusCode::UNAUTHORIZED);
        let denied_run = client
            .post(format!("{base}/api/v1/flows/x/run"))
            .send()
            .await
            .unwrap();
        assert_eq!(denied_run.status(), StatusCode::UNAUTHORIZED);
        let denied_metrics = client.get(format!("{base}/metrics")).send().await.unwrap();
        assert_eq!(denied_metrics.status(), StatusCode::UNAUTHORIZED);
        let ok_metrics = client
            .get(format!("{base}/metrics"))
            .bearer_auth("s3cret-token")
            .send()
            .await
            .unwrap();
        assert_eq!(ok_metrics.status(), StatusCode::OK);
        for public in ["/api/v1/health", "/api/v1/status", "/api/v1/auth/status"] {
            let resp = client.get(format!("{base}{public}")).send().await.unwrap();
            assert_eq!(resp.status(), StatusCode::OK, "{public} should be public");
        }
        let spa = client.get(&base).send().await.unwrap();
        #[cfg(feature = "embed-ui")]
        assert_eq!(spa.status(), StatusCode::OK);
        #[cfg(not(feature = "embed-ui"))]
        assert_eq!(spa.status(), StatusCode::NOT_FOUND);

        // Bearer token works; a wrong one does not.
        let ok = client
            .get(format!("{base}/api/v1/flows"))
            .bearer_auth("s3cret-token")
            .send()
            .await
            .unwrap();
        assert_eq!(ok.status(), StatusCode::OK);
        let wrong = client
            .get(format!("{base}/api/v1/flows"))
            .bearer_auth("nope")
            .send()
            .await
            .unwrap();
        assert_eq!(wrong.status(), StatusCode::UNAUTHORIZED);

        // Login issues an HttpOnly session cookie that unlocks the API.
        let bad_login = client
            .post(format!("{base}/api/v1/auth/login"))
            .json(&json!({ "token": "wrong" }))
            .send()
            .await
            .unwrap();
        assert_eq!(bad_login.status(), StatusCode::UNAUTHORIZED);

        let login = client
            .post(format!("{base}/api/v1/auth/login"))
            .json(&json!({ "token": "s3cret-token" }))
            .send()
            .await
            .unwrap();
        assert_eq!(login.status(), StatusCode::OK);
        let set_cookie = login
            .headers()
            .get(reqwest::header::SET_COOKIE)
            .unwrap()
            .to_str()
            .unwrap()
            .to_string();
        assert!(set_cookie.contains("HttpOnly"));
        assert!(set_cookie.contains("SameSite=Strict"));
        assert!(!set_cookie.contains("s3cret-token"));
        let cookie_pair = set_cookie.split(';').next().unwrap().to_string();

        let via_cookie = client
            .get(format!("{base}/api/v1/flows"))
            .header(reqwest::header::COOKIE, &cookie_pair)
            .send()
            .await
            .unwrap();
        assert_eq!(via_cookie.status(), StatusCode::OK);

        let status: Value = client
            .get(format!("{base}/api/v1/auth/status"))
            .header(reqwest::header::COOKIE, &cookie_pair)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(status["auth_required"], true);
        assert_eq!(status["authenticated"], true);

        // CORS is only granted to the configured origin.
        let allowed_origin = client
            .get(format!("{base}/api/v1/health"))
            .header(reqwest::header::ORIGIN, "https://studio.example.com")
            .send()
            .await
            .unwrap();
        assert_eq!(
            allowed_origin
                .headers()
                .get("access-control-allow-origin")
                .map(|v| v.to_str().unwrap()),
            Some("https://studio.example.com")
        );
        let other_origin = client
            .get(format!("{base}/api/v1/health"))
            .header(reqwest::header::ORIGIN, "https://evil.example.com")
            .send()
            .await
            .unwrap();
        assert!(other_origin
            .headers()
            .get("access-control-allow-origin")
            .is_none());
    }

    #[tokio::test]
    async fn login_is_rate_limited_after_repeated_failures() {
        let storage = Arc::new(Storage::in_memory().await.unwrap());
        let scheduler = Arc::new(Scheduler::new(storage.clone(), Arc::new(FlowExecutor::new()), 4));
        let state = AppState { storage, scheduler };
        let opts = ServerOptions {
            admin_token: Some("right-token".to_string()),
            cors_origins: Vec::new(),
            cookie_secure: true,
            trusted_proxies: vec!["127.0.0.1".to_string()],
        };
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(
                listener,
                build_router_with_options(state, opts)
                    .into_make_service_with_connect_info::<SocketAddr>(),
            )
            .await
            .unwrap();
        });
        let client = reqwest::Client::new();
        let url = format!("http://{addr}/api/v1/auth/login");

        for _ in 0..5 {
            let resp = client
                .post(&url)
                .header("x-forwarded-for", "198.51.100.10")
                .json(&json!({ "token": "guess" }))
                .send()
                .await
                .unwrap();
            assert_eq!(resp.status(), StatusCode::UNAUTHORIZED);
        }
        let locked = client
            .post(&url)
            .header("x-forwarded-for", "198.51.100.10")
            .json(&json!({ "token": "right-token" }))
            .send()
            .await
            .unwrap();
        assert_eq!(locked.status(), StatusCode::TOO_MANY_REQUESTS);

        // Different client IP is not locked out and receives Secure cookie when cookie_secure=true
        let other_ip_ok = client
            .post(&url)
            .header("x-forwarded-for", "198.51.100.20")
            .json(&json!({ "token": "right-token" }))
            .send()
            .await
            .unwrap();
        assert_eq!(other_ip_ok.status(), StatusCode::OK);
        let set_cookie = other_ip_ok
            .headers()
            .get(reqwest::header::SET_COOKIE)
            .unwrap()
            .to_str()
            .unwrap();
        assert!(set_cookie.contains("Secure"));
    }

    #[tokio::test]
    async fn paket_a_single_node_versions_incidents_branding_and_audit() {
        use axum::routing::get as ax_get;
        let target_app = Router::new().route("/ok", ax_get(|| async { "hello" }));
        let target_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let target_addr = target_listener.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(target_listener, target_app).await.unwrap() });

        let storage = Arc::new(Storage::in_memory().await.unwrap());
        let scheduler = Arc::new(Scheduler::new(storage.clone(), Arc::new(FlowExecutor::new()), 4));
        let state = AppState { storage, scheduler };
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, build_router(state)).await.unwrap();
        });
        let base = format!("http://{addr}");
        let client = reqwest::Client::new();

        let yaml_v1 = format!(
            "schema_version: 1\nid: p-flow\nname: \"Paket A Flow\"\nnodes:\n  - id: step1\n    type: http_act\n    config:\n      method: GET\n      url: \"http://{target_addr}/ok\"\n    assertions:\n      - type: status_code\n        expect: 200\nedges: []\n"
        );
        let yaml_v2 = yaml_v1.replace("Paket A Flow", "Paket A Flow v2");

        client
            .post(format!("{base}/api/v1/flows"))
            .json(&json!({ "dsl_yaml": yaml_v1, "enabled": true }))
            .send()
            .await
            .unwrap();
        client
            .post(format!("{base}/api/v1/flows"))
            .json(&json!({ "dsl_yaml": yaml_v2, "enabled": true }))
            .send()
            .await
            .unwrap();

        // Single-node run
        let node_res: Value = client
            .post(format!("{base}/api/v1/flows/p-flow/nodes/step1/run"))
            .json(&json!({}))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(node_res["status"], "PASSED");

        // Running draft YAML without saving uses the draft immediately and does not overwrite stored flow
        let draft_res: Value = client
            .post(format!("{base}/api/v1/flows/p-flow/run"))
            .json(&json!({ "dsl_yaml": yaml_v1.replace("Paket A Flow", "Unsaved Draft") }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(draft_res["status"], "PASSED");

        // Flow versions + restore
        let versions: Value = client
            .get(format!("{base}/api/v1/flows/p-flow/versions"))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(versions.as_array().unwrap().len(), 2);
        let v1_id = versions[1]["id"].as_str().unwrap();
        let restored: Value = client
            .post(format!("{base}/api/v1/flows/p-flow/versions/{v1_id}/restore"))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(restored["name"], "Paket A Flow");

        // Status branding + incident CRUD reflected in /api/v1/status
        client
            .post(format!("{base}/api/v1/status/config"))
            .json(&json!({
                "title": "VeriKnot Cloud",
                "description": "Production endpoints",
                "logo_url": null,
                "show_incidents": true
            }))
            .send()
            .await
            .unwrap();
        let inc: Value = client
            .post(format!("{base}/api/v1/incidents"))
            .json(&json!({
                "flow_id": "p-flow",
                "title": "Latency spike",
                "severity": "minor",
                "message": "Investigating elevated p95"
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let inc_id = inc["id"].as_str().unwrap();
        client
            .post(format!("{base}/api/v1/incidents/{inc_id}/updates"))
            .json(&json!({ "status": "resolved", "message": "Mitigated" }))
            .send()
            .await
            .unwrap();

        let pub_status: Value = client
            .get(format!("{base}/api/v1/status?hours=24"))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(pub_status["branding"]["title"], "VeriKnot Cloud");
        assert_eq!(pub_status["incidents"].as_array().unwrap().len(), 1);
        assert_eq!(pub_status["incidents"][0]["status"], "resolved");

        // Audit logs recorded mutating actions
        let audit_logs: Value = client
            .get(format!("{base}/api/v1/audit?limit=50"))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert!(audit_logs.as_array().unwrap().len() >= 5);

        // Observability config CRUD & trace_id on run
        let obs_save: Value = client
            .post(format!("{base}/api/v1/observability/config"))
            .json(&json!({ "trace_url_template": "https://jaeger.example.com/trace/{{trace_id}}" }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(
            obs_save["trace_url_template"],
            "https://jaeger.example.com/trace/{{trace_id}}"
        );
        let obs_get: Value = client
            .get(format!("{base}/api/v1/observability/config"))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(
            obs_get["trace_url_template"],
            "https://jaeger.example.com/trace/{{trace_id}}"
        );
    }

    #[tokio::test]
    async fn heartbeat_ping_timeout_and_recovery_lifecycle() {
        let storage = Arc::new(Storage::in_memory().await.unwrap());
        let scheduler = Arc::new(Scheduler::new(storage.clone(), Arc::new(FlowExecutor::new()), 2));
        let state = AppState {
            storage: storage.clone(),
            scheduler: scheduler.clone(),
        };
        let opts = ServerOptions {
            admin_token: Some("admin-secret".to_string()),
            ..Default::default()
        };
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, build_router_with_options(state, opts))
                .await
                .unwrap();
        });

        let client = reqwest::Client::new();
        let base = format!("http://{addr}");

        // Create heartbeat with admin token
        let created: Value = client
            .post(format!("{base}/api/v1/heartbeats"))
            .bearer_auth("admin-secret")
            .json(&json!({
                "name": "Nightly Backup",
                "expected_interval_secs": 60,
                "grace_period_secs": 15,
                "notify_channels": []
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let hb_id = created["id"].as_str().unwrap().to_string();
        let token = created["token"].as_str().unwrap().to_string();
        assert_eq!(created["status"], "PENDING");

        // Unknown token returns 404
        let bad_ping = client
            .get(format!("{base}/hb/nonexistent-token"))
            .send()
            .await
            .unwrap();
        assert_eq!(bad_ping.status(), StatusCode::NOT_FOUND);

        // Passive GET /hb/:token works WITHOUT admin token and transitions to UP
        let ping1: Value = client
            .get(format!("{base}/hb/{token}"))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(ping1["ok"], true);
        assert_eq!(ping1["status"], "UP");
        assert_eq!(ping1["recovered"], false);

        // Simulate overdue heartbeat (last_ping_at > expected_interval + grace_period ago)
        storage
            .set_heartbeat_last_ping(
                &hb_id,
                chrono::Utc::now() - chrono::Duration::seconds(120),
                "UP",
            )
            .await
            .unwrap();
        let down_count = scheduler.check_heartbeats().await.unwrap();
        assert_eq!(down_count, 1);

        let list: Vec<Value> = client
            .get(format!("{base}/api/v1/heartbeats"))
            .bearer_auth("admin-secret")
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(list[0]["status"], "DOWN");

        // Next POST /hb/:token recovers to UP with recovered=true
        let ping2: Value = client
            .post(format!("{base}/hb/{token}"))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(ping2["status"], "UP");
        assert_eq!(ping2["recovered"], true);
    }

    #[tokio::test]
    async fn diff_last_pass_returns_side_by_side_comparison_and_redacts_headers() {
        let storage = Arc::new(Storage::in_memory().await.unwrap());
        let scheduler = Arc::new(Scheduler::new(storage.clone(), Arc::new(FlowExecutor::new()), 2));
        let state = AppState {
            storage: storage.clone(),
            scheduler,
        };

        let yaml = r#"
schema_version: 1
id: diff-flow
name: "Diff Flow"
nodes:
  - id: step1
    type: http_act
"#;
        let spec = parse_flow_yaml(yaml).unwrap();
        storage.upsert_flow(&spec, yaml, true).await.unwrap();

        let t1 = chrono::Utc::now() - chrono::Duration::minutes(5);
        let t2 = chrono::Utc::now() - chrono::Duration::minutes(1);

        let mut pass_headers = HashMap::new();
        pass_headers.insert("Authorization".to_string(), "Bearer super-secret".to_string());
        pass_headers.insert("Content-Type".to_string(), "application/json".to_string());

        storage
            .save_run(
                "cron",
                &veriknot_core::FlowRunResult {
                    run_id: "run-pass-1".into(),
                    flow_id: "diff-flow".into(),
                    status: veriknot_core::RunStatus::Passed,
                    duration_ms: 40,
                    started_at: t1,
                    finished_at: t1,
                    trace_id: None,
                    nodes: vec![veriknot_core::NodeExecutionResult {
                        node_id: "step1".into(),
                        node_type: "http_act".into(),
                        status: veriknot_core::RunStatus::Passed,
                        teardown: false,
                        duration_ms: 40,
                        attempts: 1,
                        output: Some(veriknot_core::NodeOutput {
                            status_code: Some(200),
                            headers: pass_headers.clone(),
                            body: r#"{"ok":true}"#.into(),
                            latency_ms: 40,
                            ..Default::default()
                        }),
                        extracted: HashMap::new(),
                        assertions: Vec::new(),
                        error: None,
                    }],
                },
            )
            .await
            .unwrap();

        storage
            .save_run(
                "cron",
                &veriknot_core::FlowRunResult {
                    run_id: "run-fail-2".into(),
                    flow_id: "diff-flow".into(),
                    status: veriknot_core::RunStatus::Failed,
                    duration_ms: 190,
                    started_at: t2,
                    finished_at: t2,
                    trace_id: None,
                    nodes: vec![veriknot_core::NodeExecutionResult {
                        node_id: "step1".into(),
                        node_type: "http_act".into(),
                        status: veriknot_core::RunStatus::Failed,
                        teardown: false,
                        duration_ms: 190,
                        attempts: 1,
                        output: Some(veriknot_core::NodeOutput {
                            status_code: Some(500),
                            headers: pass_headers,
                            body: r#"{"error":"boom"}"#.into(),
                            latency_ms: 190,
                            ..Default::default()
                        }),
                        extracted: HashMap::new(),
                        assertions: Vec::new(),
                        error: None,
                    }],
                },
            )
            .await
            .unwrap();

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, build_router(state)).await.unwrap();
        });

        let diff: Value = reqwest::Client::new()
            .get(format!("http://{addr}/api/v1/runs/run-fail-2/diff-last-pass"))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();

        assert_eq!(diff["has_last_pass"], true);
        assert_eq!(diff["last_pass_run_id"], "run-pass-1");
        let n = &diff["nodes"][0];
        assert_eq!(n["passed_status_code"], 200);
        assert_eq!(n["failed_status_code"], 500);
        assert_eq!(n["latency_delta_ms"], 150);
        assert_eq!(n["passed_headers"]["Authorization"], "[REDACTED]");
        assert_eq!(n["failed_headers"]["Authorization"], "[REDACTED]");
        assert_eq!(n["passed_body"], r#"{"ok":true}"#);
        assert_eq!(n["failed_body"], r#"{"error":"boom"}"#);
    }
}
