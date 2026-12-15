use anyhow::{anyhow, Result};
use chrono::{DateTime, Utc};
use cron::Schedule;
use std::collections::{HashMap, HashSet};
use std::str::FromStr;
use std::sync::Arc;
use tokio::sync::{mpsc::UnboundedSender, watch, Mutex, Semaphore};
use tracing::{error, info, warn};
use uuid::Uuid;
use veriknot_core::{parse_flow_yaml, FlowRunResult, FlowSpec, NodeOutput, RunEvent, RunStatus};
use veriknot_notify::{build_notifier, evaluate_alert_transition, AlertPayload};
use veriknot_runners::{FlowExecutor, FlowResolver};
use veriknot_storage::{RetentionPolicy, Storage, StoredAlertEvent, StoredHeartbeat};

pub mod sync;
pub use sync::{sync_dir_once, watch_flows_dir, DirSyncState, SyncReport};
pub use veriknot_notify::AlertEventType;

/// Resolves `subflow` targets from SQLite `Storage`.
pub struct StorageFlowResolver {
    storage: Arc<Storage>,
}

impl StorageFlowResolver {
    pub fn new(storage: Arc<Storage>) -> Self {
        Self { storage }
    }
}

#[async_trait::async_trait]
impl FlowResolver for StorageFlowResolver {
    async fn resolve_flow(&self, flow_id: &str) -> Result<Option<FlowSpec>> {
        match self.storage.get_flow(flow_id).await? {
            Some(stored) => Ok(Some(parse_flow_yaml(&stored.dsl_yaml)?)),
            None => Ok(None),
        }
    }
}

/// Normalize 5-field standard cron (`* * * * *`) into 6-field cron (`0 * * * * *`) required by `cron` crate.
pub fn normalize_cron_expr(expr: &str) -> Result<String> {
    let parts: Vec<&str> = expr.split_whitespace().collect();
    match parts.len() {
        5 => Ok(format!("0 {}", parts.join(" "))),
        6 | 7 => Ok(parts.join(" ")),
        other => Err(anyhow!(
            "Invalid cron expression '{expr}': expected 5 or 6 fields, got {other}"
        )),
    }
}

/// Parse a 5-field or 6-field cron expression.
pub fn parse_cron(expr: &str) -> Result<Schedule> {
    let normalized = normalize_cron_expr(expr)?;
    Schedule::from_str(&normalized)
        .map_err(|e| anyhow!("Invalid cron expression '{expr}': {e}"))
}

/// Dispatch a Failure or Recovery notification for a passive heartbeat to its configured alert channels.
pub async fn notify_heartbeat_event(
    storage: &Storage,
    hb: &StoredHeartbeat,
    event_type: AlertEventType,
    summary: String,
) -> Result<()> {
    if hb.notify_channels.is_empty() {
        return Ok(());
    }
    let channels = storage.list_alert_channels().await?;
    let payload = AlertPayload {
        flow_id: format!("hb:{}", hb.id),
        flow_name: format!("Heartbeat: {}", hb.name),
        run_id: Uuid::new_v4().to_string(),
        event_type,
        duration_ms: 0,
        summary,
    };
    for channel in channels
        .into_iter()
        .filter(|c| c.enabled && hb.notify_channels.contains(&c.id))
    {
        if let Ok(notifier) = build_notifier(&channel.channel_type, &channel.config_json) {
            if let Err(e) = notifier.send(&payload).await {
                warn!(channel_id = %channel.id, "Failed to deliver heartbeat alert: {e}");
            }
        }
    }
    Ok(())
}

/// Coordinates scheduled flow executions, overlap protection, evidence persistence, and alerting.
pub struct Scheduler {
    storage: Arc<Storage>,
    executor: Arc<FlowExecutor>,
    running_flows: Arc<Mutex<HashSet<String>>>,
    concurrency: Arc<Semaphore>,
    retention_policy: RetentionPolicy,
}

impl Scheduler {
    pub fn new(storage: Arc<Storage>, executor: Arc<FlowExecutor>, max_concurrency: usize) -> Self {
        Self {
            storage,
            executor,
            running_flows: Arc::new(Mutex::new(HashSet::new())),
            concurrency: Arc::new(Semaphore::new(max_concurrency.max(1))),
            retention_policy: RetentionPolicy::default(),
        }
    }

    pub fn with_retention_days(mut self, days: i64) -> Self {
        let clamped = days.max(1);
        self.retention_policy = RetentionPolicy {
            passed_days: clamped,
            failed_days: clamped,
        };
        self
    }

    pub fn with_retention_policy(mut self, policy: RetentionPolicy) -> Self {
        self.retention_policy = RetentionPolicy {
            passed_days: policy.passed_days.max(1),
            failed_days: policy.failed_days.max(1),
        };
        self
    }

    /// Execute a single stored flow by ID, honoring `skip_if_running` overlap policy and dispatching alerts.
    /// Returns `Ok(None)` if skipped due to an in-flight run.
    pub async fn run_once_for_flow(
        &self,
        flow_id: &str,
        trigger_type: &str,
        env: HashMap<String, String>,
        secrets: HashMap<String, String>,
    ) -> Result<Option<FlowRunResult>> {
        self.run_once_for_flow_with_events(flow_id, trigger_type, env, secrets, None)
            .await
    }

    /// Execute a flow once while optionally streaming `RunEvent`s over `tx`.
    /// Returns `Ok(None)` if skipped due to an in-flight run.
    pub async fn run_once_for_flow_with_events(
        &self,
        flow_id: &str,
        trigger_type: &str,
        env: HashMap<String, String>,
        secrets: HashMap<String, String>,
        tx: Option<UnboundedSender<RunEvent>>,
    ) -> Result<Option<FlowRunResult>> {
        let stored = self
            .storage
            .get_flow(flow_id)
            .await?
            .ok_or_else(|| anyhow!("Flow '{flow_id}' not found"))?;

        if stored.overlap_policy == "skip_if_running" {
            let mut active = self.running_flows.lock().await;
            if active.contains(flow_id) {
                warn!(flow_id, "Skipping scheduled run due to overlap_policy=skip_if_running");
                return Ok(None);
            }
            active.insert(flow_id.to_string());
        }

        let _permit = self.concurrency.acquire().await?;
        let spec = parse_flow_yaml(&stored.dsl_yaml)?;
        let (mut merged_env, mut merged_secrets) = self.storage.resolve_default_environment().await?;
        merged_env.extend(env);
        merged_secrets.extend(secrets);
        let exec_result = self
            .executor
            .execute_with_events(&spec, merged_env, merged_secrets, tx)
            .await;

        if stored.overlap_policy == "skip_if_running" {
            let mut active = self.running_flows.lock().await;
            active.remove(flow_id);
        }

        let result = exec_result?;
        self.storage.save_run(trigger_type, &result).await?;
        self.process_alerts(&stored.name, &result).await?;
        Ok(Some(result))
    }

    /// Execute an arbitrary draft `.veriknot.yaml` immediately without saving it to `flows`.
    /// If a flow with the same `id` already exists in storage, the run history entry is persisted
    /// (without overwriting the saved flow definition or triggering alerts).
    pub async fn run_draft_yaml(
        &self,
        dsl_yaml: &str,
        trigger_type: &str,
        env: HashMap<String, String>,
        secrets: HashMap<String, String>,
    ) -> Result<FlowRunResult> {
        let spec = parse_flow_yaml(dsl_yaml)?;
        let _permit = self.concurrency.acquire().await?;
        let (mut merged_env, mut merged_secrets) = self.storage.resolve_default_environment().await?;
        merged_env.extend(env);
        merged_secrets.extend(secrets);
        let result = self
            .executor
            .execute(&spec, merged_env, merged_secrets)
            .await?;
        if self.storage.get_flow(&spec.id).await?.is_some() {
            self.storage.save_run(trigger_type, &result).await?;
        }
        Ok(result)
    }

    /// Execute an interactive editor run (optionally with pinned upstream outputs and/or partial `up_to_node`).
    /// Does not persist to production run history or trigger alerts when partial/pinned.
    pub async fn run_draft_interactive(
        &self,
        dsl_yaml: &str,
        pinned_outputs: HashMap<String, NodeOutput>,
        up_to_node: Option<&str>,
    ) -> Result<FlowRunResult> {
        let spec = parse_flow_yaml(dsl_yaml)?;
        let _permit = self.concurrency.acquire().await?;
        let (env, secrets) = self.storage.resolve_default_environment().await?;
        self.executor
            .execute_interactive(&spec, env, secrets, &pinned_outputs, up_to_node)
            .await
    }

    /// Execute a single node in isolation for interactive debugging.
    /// Uses `override_dsl_yaml` when provided (to test unsaved canvas edits) and seeds context
    /// from the default environment and the latest stored run's upstream node outputs.
    pub async fn run_single_node(
        &self,
        flow_id: &str,
        node_id: &str,
        override_dsl_yaml: Option<&str>,
        vars_override: HashMap<String, String>,
    ) -> Result<veriknot_core::NodeExecutionResult> {
        let yaml_owned;
        let yaml: &str = match override_dsl_yaml {
            Some(y) if !y.trim().is_empty() => y,
            _ => {
                let stored = self
                    .storage
                    .get_flow(flow_id)
                    .await?
                    .ok_or_else(|| anyhow!("Flow '{flow_id}' not found"))?;
                yaml_owned = stored.dsl_yaml;
                &yaml_owned
            }
        };

        let spec = parse_flow_yaml(yaml)?;
        let (env, secrets) = self.storage.resolve_default_environment().await?;
        let seed_results = match self.storage.list_runs(flow_id, 1).await?.first() {
            Some(latest) => self
                .storage
                .get_run(&latest.id)
                .await?
                .map(|r| r.nodes)
                .unwrap_or_default(),
            None => Vec::new(),
        };

        let _permit = self.concurrency.acquire().await?;
        self.executor
            .execute_single_node(&spec, node_id, env, secrets, vars_override, &seed_results)
            .await
    }

    async fn process_alerts(&self, flow_name: &str, result: &FlowRunResult) -> Result<()> {
        let rules = self.storage.list_alert_rules_for_flow(&result.flow_id).await?;
        let active_window = self
            .storage
            .find_active_maintenance_window(&result.flow_id, Utc::now())
            .await?;

        let summary = build_failure_summary(result);
        let mut incident_checked = false;

        for rule in rules {
            let (new_count, new_state, maybe_event) = evaluate_alert_transition(
                result.status,
                rule.consecutive_failures_count,
                rule.consecutive_failures_threshold,
                &rule.last_state,
            );
            self.storage
                .update_alert_rule_state(&rule.id, new_count, new_state)
                .await?;

            if let Some(event_type) = maybe_event {
                let event_label = match event_type {
                    AlertEventType::Failure => "FAILURE",
                    AlertEventType::Recovery => "RECOVERY",
                };

                if let Some(ref win) = active_window {
                    self.storage
                        .record_alert_event(&StoredAlertEvent {
                            id: Uuid::new_v4().to_string(),
                            alert_rule_id: rule.id.clone(),
                            flow_run_id: result.run_id.clone(),
                            event_type: event_label.to_string(),
                            delivery_status: "SUPPRESSED".to_string(),
                            error_message: Some(format!(
                                "Silenced by maintenance window '{}'",
                                win.name
                            )),
                            sent_at: Utc::now(),
                        })
                        .await?;
                    continue;
                }

                if !incident_checked {
                    incident_checked = true;
                    match event_type {
                        AlertEventType::Failure => {
                            if self
                                .storage
                                .find_open_incident_for_flow(&result.flow_id)
                                .await?
                                .is_none()
                            {
                                let _ = self
                                    .storage
                                    .create_incident(
                                        &result.flow_id,
                                        &format!("{flow_name} is failing"),
                                        "major",
                                        &format!("Automated detection: {summary}"),
                                    )
                                    .await?;
                            }
                        }
                        AlertEventType::Recovery => {
                            if let Some(open_inc) = self
                                .storage
                                .find_open_incident_for_flow(&result.flow_id)
                                .await?
                            {
                                let _ = self
                                    .storage
                                    .add_incident_update(
                                        &open_inc.id,
                                        "resolved",
                                        &format!(
                                            "Automated recovery: checks passed in {}ms",
                                            result.duration_ms
                                        ),
                                    )
                                    .await?;
                            }
                        }
                    }
                }

                let Some(channel) = self.storage.get_alert_channel(&rule.channel_id).await? else {
                    continue;
                };
                if !channel.enabled {
                    continue;
                }

                let payload = AlertPayload {
                    flow_id: result.flow_id.clone(),
                    flow_name: flow_name.to_string(),
                    run_id: result.run_id.clone(),
                    event_type,
                    duration_ms: result.duration_ms,
                    summary: summary.clone(),
                };

                let (delivery_status, error_message) =
                    match build_notifier(&channel.channel_type, &channel.config_json) {
                        Ok(notifier) => match notifier.send(&payload).await {
                            Ok(()) => ("SENT".to_string(), None),
                            Err(e) => ("FAILED".to_string(), Some(e.to_string())),
                        },
                        Err(e) => ("FAILED".to_string(), Some(e.to_string())),
                    };

                self.storage
                    .record_alert_event(&StoredAlertEvent {
                        id: Uuid::new_v4().to_string(),
                        alert_rule_id: rule.id.clone(),
                        flow_run_id: result.run_id.clone(),
                        event_type: event_label.to_string(),
                        delivery_status,
                        error_message,
                        sent_at: Utc::now(),
                    })
                    .await?;
            }
        }
        Ok(())
    }

    /// Check all passive heartbeats for missed deadlines and dispatch failure alerts.
    pub async fn check_heartbeats(&self) -> Result<usize> {
        let overdue = self.storage.check_overdue_heartbeats(Utc::now()).await?;
        let count = overdue.len();
        for hb in overdue {
            let summary = format!(
                "Heartbeat '{}' missed expected ping (interval={}s, grace={}s)",
                hb.name, hb.expected_interval_secs, hb.grace_period_secs
            );
            if let Err(e) =
                notify_heartbeat_event(&self.storage, &hb, AlertEventType::Failure, summary).await
            {
                warn!(heartbeat_id = %hb.id, "Heartbeat failure alert error: {e}");
            }
        }
        Ok(count)
    }

    /// Background tick loop checking due Cron schedules every second until `shutdown_rx` signals `true`.
    pub async fn start(self: Arc<Self>, mut shutdown_rx: watch::Receiver<bool>) {
        let mut last_due: HashMap<String, DateTime<Utc>> = HashMap::new();
        let mut last_prune = Utc::now();
        let mut last_hb_check = Utc::now();
        let mut ticker = tokio::time::interval(std::time::Duration::from_secs(1));

        loop {
            tokio::select! {
                _ = ticker.tick() => {
                    let now = Utc::now();
                    if (now - last_hb_check).num_seconds() >= 10 {
                        if let Err(e) = self.check_heartbeats().await {
                            error!("Heartbeat check error: {e}");
                        }
                        last_hb_check = now;
                    }
                    if (now - last_prune).num_seconds() >= 3600 {
                        match self.storage.prune_runs(self.retention_policy).await {
                            Ok(report) => {
                                if report.deleted_passed_runs > 0
                                    || report.deleted_failed_runs > 0
                                    || report.deleted_alert_events > 0
                                {
                                    info!(
                                        passed = report.deleted_passed_runs,
                                        failed = report.deleted_failed_runs,
                                        alerts = report.deleted_alert_events,
                                        "Pruned old runs and ran SQLite maintenance"
                                    );
                                }
                            }
                            Err(e) => error!("Retention prune error: {e}"),
                        }
                        last_prune = now;
                    }

                    match self.storage.list_flows().await {
                        Ok(flows) => {
                            for flow in flows.into_iter().filter(|f| f.enabled) {
                                let Some(ref expr) = flow.cron_expr else {
                                    continue;
                                };
                                let Ok(schedule) = parse_cron(expr) else {
                                    continue;
                                };
                                let since = last_due
                                    .get(&flow.id)
                                    .copied()
                                    .unwrap_or_else(|| now - chrono::Duration::seconds(1));
                                if let Some(next_fire) = schedule.after(&since).next() {
                                    if next_fire <= now {
                                        last_due.insert(flow.id.clone(), now);
                                        let sched = self.clone();
                                        let fid = flow.id.clone();
                                        tokio::spawn(async move {
                                            info!(flow_id = %fid, "Triggering scheduled flow");
                                            if let Err(e) = sched
                                                .run_once_for_flow(&fid, "cron", HashMap::new(), HashMap::new())
                                                .await
                                            {
                                                error!(flow_id = %fid, "Scheduled run failed: {e}");
                                            }
                                        });
                                    }
                                }
                            }
                        }
                        Err(e) => error!("Scheduler failed to list flows: {e}"),
                    }
                }
                _ = shutdown_rx.changed() => {
                    if *shutdown_rx.borrow() {
                        info!("Scheduler shutting down");
                        break;
                    }
                }
            }
        }
    }
}

fn build_failure_summary(result: &FlowRunResult) -> String {
    if result.status == RunStatus::Passed {
        return format!("All {} nodes passed", result.nodes.len());
    }
    for n in &result.nodes {
        if let Some(err) = &n.error {
            return format!("Node '{}' error: {}", n.node_id, err);
        }
        for a in &n.assertions {
            if !a.passed {
                return format!("Node '{}' assertion failed: {}", n.node_id, a.message);
            }
        }
    }
    "Flow failed".to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{routing::get, routing::post, Json, Router};
    use serde_json::json;
    use std::sync::atomic::{AtomicBool, Ordering};
    use tokio::net::TcpListener;
    use veriknot_core::parse_flow_yaml;

    #[test]
    fn tc005_cron_normalization_5_and_6_fields() {
        assert_eq!(normalize_cron_expr("*/1 * * * *").unwrap(), "0 */1 * * * *");
        assert_eq!(
            normalize_cron_expr("*/10 * * * * *").unwrap(),
            "*/10 * * * * *"
        );
        assert!(parse_cron("*/1 * * * *").is_ok());
        assert!(parse_cron("bad cron").is_err());
    }

    #[tokio::test]
    async fn tc005b_scheduler_threshold_alert_recovery_and_overlap_guard() {
        let should_fail = Arc::new(AtomicBool::new(true));
        let fail_flag = should_fail.clone();
        let alerts: Arc<std::sync::Mutex<Vec<String>>> = Arc::new(std::sync::Mutex::new(Vec::new()));
        let alerts_ref = alerts.clone();

        let app = Router::new()
            .route(
                "/health",
                get(move || {
                    let f = fail_flag.clone();
                    async move {
                        if f.load(Ordering::SeqCst) {
                            (axum::http::StatusCode::INTERNAL_SERVER_ERROR, "down")
                        } else {
                            (axum::http::StatusCode::OK, "up")
                        }
                    }
                }),
            )
            .route(
                "/hook",
                post(move |Json(v): Json<serde_json::Value>| {
                    let a = alerts_ref.clone();
                    async move {
                        a.lock()
                            .unwrap()
                            .push(v["event_type"].as_str().unwrap_or("").to_string());
                        "ok"
                    }
                }),
            );

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        let base = format!("http://{addr}");

        let storage = Arc::new(Storage::in_memory().await.unwrap());
        let yaml = format!(
            r#"
schema_version: 1
id: svc-health
name: "Service Health"
schedule:
  cron: "*/1 * * * *"
  overlap_policy: skip_if_running
nodes:
  - id: ping
    type: http_act
    config:
      method: GET
      url: "{base}/health"
    assertions:
      - type: status_code
        expect: 200
edges: []
"#
        );
        let spec = parse_flow_yaml(&yaml).unwrap();
        storage.upsert_flow(&spec, &yaml, true).await.unwrap();
        storage
            .upsert_alert_channel(
                "ch-1",
                "Local Webhook",
                "webhook",
                &json!({ "url": format!("{base}/hook") }),
                true,
            )
            .await
            .unwrap();
        storage
            .upsert_alert_rule("rule-1", "svc-health", "ch-1", 2, true)
            .await
            .unwrap();

        let sched = Arc::new(Scheduler::new(storage.clone(), Arc::new(FlowExecutor::new()), 4));

        // Fail #1 -> below threshold (2), no alert yet
        let r1 = sched
            .run_once_for_flow("svc-health", "cron", HashMap::new(), HashMap::new())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(r1.status, RunStatus::Failed);
        assert_eq!(alerts.lock().unwrap().len(), 0);

        // Fail #2 -> hits threshold (2), emits FAILURE
        let r2 = sched
            .run_once_for_flow("svc-health", "cron", HashMap::new(), HashMap::new())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(r2.status, RunStatus::Failed);
        assert_eq!(*alerts.lock().unwrap(), vec!["FAILURE"]);

        // Service recovers -> emits RECOVERY
        should_fail.store(false, Ordering::SeqCst);
        let r3 = sched
            .run_once_for_flow("svc-health", "cron", HashMap::new(), HashMap::new())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(r3.status, RunStatus::Passed);
        assert_eq!(*alerts.lock().unwrap(), vec!["FAILURE", "RECOVERY"]);

        // Overlap guard test
        sched
            .running_flows
            .lock()
            .await
            .insert("svc-health".to_string());
        let skipped = sched
            .run_once_for_flow("svc-health", "cron", HashMap::new(), HashMap::new())
            .await
            .unwrap();
        assert!(skipped.is_none());
    }

    #[tokio::test]
    async fn tc015_maintenance_window_suppresses_alert_delivery() {
        use axum::{routing::post, Json, Router};
        use std::sync::atomic::{AtomicUsize, Ordering};
        use tokio::net::TcpListener;
        use veriknot_core::parse_flow_yaml;

        let delivered = Arc::new(AtomicUsize::new(0));
        let delivered_clone = delivered.clone();
        let hook_app = Router::new().route(
            "/hook",
            post(move |Json(_body): Json<serde_json::Value>| {
                let d = delivered_clone.clone();
                async move {
                    d.fetch_add(1, Ordering::SeqCst);
                    "ok"
                }
            }),
        );
        let hook_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let hook_addr = hook_listener.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(hook_listener, hook_app).await.unwrap() });

        let storage = Arc::new(Storage::in_memory().await.unwrap());
        let yaml = r#"
schema_version: 1
id: mw-test-flow
name: "Maintenance Flow"
nodes:
  - id: fail_cmd
    type: cli_act
    config:
      command: "sh"
      args: ["-c", "exit 1"]
    assertions:
      - type: exit_code
        expect: 0
edges: []
"#;
        let spec = parse_flow_yaml(yaml).unwrap();
        storage.upsert_flow(&spec, yaml, true).await.unwrap();
        storage
            .upsert_alert_channel(
                "ch-mw",
                "Hook",
                "webhook",
                &serde_json::json!({ "url": format!("http://{hook_addr}/hook") }),
                true,
            )
            .await
            .unwrap();
        storage
            .upsert_alert_rule("rule-mw", "mw-test-flow", "ch-mw", 1, true)
            .await
            .unwrap();

        let now = Utc::now();
        storage
            .upsert_maintenance_window(
                "mw-1",
                "Deploy Window",
                Some("mw-test-flow"),
                now - chrono::Duration::minutes(5),
                now + chrono::Duration::minutes(5),
                Some("Release deploy"),
                true,
            )
            .await
            .unwrap();

        let sched = Scheduler::new(storage, Arc::new(FlowExecutor::new()), 2);
        let res = sched
            .run_once_for_flow("mw-test-flow", "cron", HashMap::new(), HashMap::new())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(res.status, RunStatus::Failed);
        assert_eq!(delivered.load(Ordering::SeqCst), 0);
        // Suppressed failure must not open an incident
        assert!(sched
            .storage
            .find_open_incident_for_flow("mw-test-flow")
            .await
            .unwrap()
            .is_none());
    }

    #[tokio::test]
    async fn auto_incident_opens_on_failure_and_resolves_on_recovery() {
        use axum::{routing::get, Router};
        use std::sync::atomic::{AtomicBool, Ordering};
        use tokio::net::TcpListener;
        use veriknot_core::parse_flow_yaml;

        let failing = Arc::new(AtomicBool::new(true));
        let fail_flag = failing.clone();
        let app = Router::new().route(
            "/health",
            get(move || {
                let f = fail_flag.clone();
                async move {
                    if f.load(Ordering::SeqCst) {
                        (axum::http::StatusCode::INTERNAL_SERVER_ERROR, "down")
                    } else {
                        (axum::http::StatusCode::OK, "up")
                    }
                }
            }),
        );
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });

        let storage = Arc::new(Storage::in_memory().await.unwrap());
        let yaml = format!(
            r#"
schema_version: 1
id: inc-auto-flow
name: "Checkout API"
nodes:
  - id: check
    type: http_act
    config:
      method: GET
      url: "http://{addr}/health"
    assertions:
      - type: status_code
        expect: 200
edges: []
"#
        );
        let spec = parse_flow_yaml(&yaml).unwrap();
        storage.upsert_flow(&spec, &yaml, true).await.unwrap();
        storage
            .upsert_alert_channel(
                "ch-inc",
                "Hook",
                "webhook",
                &serde_json::json!({ "url": format!("http://{addr}/noop") }),
                true,
            )
            .await
            .unwrap();
        storage
            .upsert_alert_rule("rule-inc", "inc-auto-flow", "ch-inc", 1, true)
            .await
            .unwrap();

        let sched = Scheduler::new(storage.clone(), Arc::new(FlowExecutor::new()), 2);
        sched
            .run_once_for_flow("inc-auto-flow", "cron", HashMap::new(), HashMap::new())
            .await
            .unwrap();
        let open_inc = storage
            .find_open_incident_for_flow("inc-auto-flow")
            .await
            .unwrap()
            .expect("incident should open on failure");
        assert_eq!(open_inc.status, "investigating");

        failing.store(false, Ordering::SeqCst);
        sched
            .run_once_for_flow("inc-auto-flow", "cron", HashMap::new(), HashMap::new())
            .await
            .unwrap();
        assert!(storage
            .find_open_incident_for_flow("inc-auto-flow")
            .await
            .unwrap()
            .is_none());
        let all = storage.list_incidents(10, true).await.unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].status, "resolved");
        assert_eq!(all[0].updates.len(), 2);
    }
}
