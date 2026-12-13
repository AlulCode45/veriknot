pub mod schema;
pub mod vault;

use anyhow::{Context, Result};
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions};
use sqlx::{Row, SqlitePool};
use std::collections::HashMap;
use std::str::FromStr;
use uuid::Uuid;
use vault::SecretVault;
use veriknot_core::{parse_flow_yaml, FlowRunResult, FlowSpec, RunStatus};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredFlow {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub dsl_yaml: String,
    pub cron_expr: Option<String>,
    pub overlap_policy: String,
    pub enabled: bool,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredRunSummary {
    pub id: String,
    pub flow_id: String,
    pub trigger_type: String,
    pub status: String,
    pub duration_ms: i64,
    pub started_at: DateTime<Utc>,
    pub finished_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FlowMetrics {
    pub flow_id: String,
    pub window_hours: i64,
    pub total_runs: usize,
    pub passed_runs: usize,
    pub failed_runs: usize,
    pub uptime_pct: Option<f64>,
    pub p50_ms: Option<i64>,
    pub p95_ms: Option<i64>,
    pub avg_ms: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StatusHistoryTick {
    pub run_id: String,
    pub status: String,
    pub duration_ms: i64,
    pub started_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FlowStatusEntry {
    pub flow_id: String,
    pub name: String,
    pub description: Option<String>,
    pub cron_expr: Option<String>,
    pub enabled: bool,
    pub current_status: String,
    pub in_maintenance: bool,
    pub uptime_pct: Option<f64>,
    pub p95_ms: Option<i64>,
    pub last_run_at: Option<DateTime<Utc>>,
    pub recent_runs: Vec<StatusHistoryTick>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredFlowVersion {
    pub id: String,
    pub flow_id: String,
    pub version_number: i64,
    pub dsl_yaml: String,
    pub change_note: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredIncidentUpdate {
    pub id: String,
    pub incident_id: String,
    pub status: String,
    pub message: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredIncident {
    pub id: String,
    pub flow_id: String,
    pub flow_name: Option<String>,
    pub title: String,
    pub status: String,
    pub severity: String,
    pub started_at: DateTime<Utc>,
    pub resolved_at: Option<DateTime<Utc>>,
    pub updated_at: DateTime<Utc>,
    pub updates: Vec<StoredIncidentUpdate>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StatusPageConfig {
    pub title: String,
    pub description: String,
    pub logo_url: Option<String>,
    pub show_incidents: bool,
}

impl Default for StatusPageConfig {
    fn default() -> Self {
        Self {
            title: "VeriKnot Status".to_string(),
            description: "Real-time synthetic monitoring and service health".to_string(),
            logo_url: None,
            show_incidents: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ObservabilityConfig {
    pub trace_url_template: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredAuditLog {
    pub id: String,
    pub action: String,
    pub resource_type: String,
    pub resource_id: String,
    pub actor: String,
    pub details_json: Option<serde_json::Value>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PublicStatusSummary {
    pub overall_status: String,
    pub window_hours: i64,
    pub generated_at: DateTime<Utc>,
    pub branding: StatusPageConfig,
    pub incidents: Vec<StoredIncident>,
    pub flows: Vec<FlowStatusEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredAlertChannel {
    pub id: String,
    pub name: String,
    pub channel_type: String,
    pub config_json: serde_json::Value,
    pub enabled: bool,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredAlertRule {
    pub id: String,
    pub flow_id: String,
    pub channel_id: String,
    pub consecutive_failures_threshold: i64,
    pub consecutive_failures_count: i64,
    pub last_state: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredAlertEvent {
    pub id: String,
    pub alert_rule_id: String,
    pub flow_run_id: String,
    pub event_type: String,
    pub delivery_status: String,
    pub error_message: Option<String>,
    pub sent_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredMaintenanceWindow {
    pub id: String,
    pub name: String,
    pub flow_id: Option<String>,
    pub starts_at: DateTime<Utc>,
    pub ends_at: DateTime<Utc>,
    pub reason: Option<String>,
    pub enabled: bool,
    pub created_at: DateTime<Utc>,
}

/// Public representation of an environment (secret values are never exposed; only key names).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredEnvironmentPublic {
    pub name: String,
    pub variables: HashMap<String, String>,
    pub secret_keys: Vec<String>,
    pub is_default: bool,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredHeartbeat {
    pub id: String,
    pub name: String,
    pub token: String,
    pub expected_interval_secs: i64,
    pub grace_period_secs: i64,
    pub last_ping_at: Option<DateTime<Utc>>,
    pub status: String,
    pub notify_channels: Vec<String>,
    pub created_at: DateTime<Utc>,
}

/// Retention windows (in days) for run history pruning.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RetentionPolicy {
    pub passed_days: i64,
    pub failed_days: i64,
}

impl Default for RetentionPolicy {
    fn default() -> Self {
        Self {
            passed_days: 7,
            failed_days: 30,
        }
    }
}

/// Summary of rows removed by [`Storage::prune_runs`].
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct PruneReport {
    pub deleted_passed_runs: u64,
    pub deleted_failed_runs: u64,
    pub deleted_alert_events: u64,
}

/// SQLite (WAL) persistence layer for flows, runs, environments vault, and alerting state.
#[derive(Clone)]
pub struct Storage {
    pool: SqlitePool,
    vault: SecretVault,
}

impl Storage {
    /// Connect to a SQLite database (file or `sqlite::memory:`), enable WAL + busy_timeout, and run migrations.
    pub async fn connect(database_url: &str) -> Result<Self> {
        let is_memory = database_url.contains(":memory:");
        let opts = SqliteConnectOptions::from_str(database_url)
            .with_context(|| format!("Invalid SQLite URL: {database_url}"))?
            .create_if_missing(true)
            .journal_mode(if is_memory {
                SqliteJournalMode::Memory
            } else {
                SqliteJournalMode::Wal
            })
            .busy_timeout(std::time::Duration::from_millis(5000))
            .foreign_keys(true);

        let max_conns = if is_memory { 1 } else { 5 };
        let pool = SqlitePoolOptions::new()
            .max_connections(max_conns)
            .connect_with(opts)
            .await?;

        sqlx::raw_sql(schema::MIGRATIONS).execute(&pool).await?;
        let vault = SecretVault::initialize(is_memory)?;
        Ok(Self { pool, vault })
    }

    pub async fn in_memory() -> Result<Self> {
        Self::connect("sqlite::memory:").await
    }

    pub fn pool(&self) -> &SqlitePool {
        &self.pool
    }

    pub async fn upsert_flow(
        &self,
        spec: &FlowSpec,
        dsl_yaml: &str,
        enabled: bool,
    ) -> Result<StoredFlow> {
        let now = Utc::now();
        let now_str = now.to_rfc3339();
        let cron_expr = spec.schedule.as_ref().map(|s| s.cron.clone());
        let overlap_policy = spec
            .schedule
            .as_ref()
            .map(|s| s.overlap_policy.clone())
            .unwrap_or_else(|| "skip_if_running".to_string());

        sqlx::query(
            r#"
            INSERT INTO flows (id, name, description, dsl_yaml, cron_expr, overlap_policy, enabled, created_at, updated_at)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)
            ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                description = excluded.description,
                dsl_yaml = excluded.dsl_yaml,
                cron_expr = excluded.cron_expr,
                overlap_policy = excluded.overlap_policy,
                enabled = excluded.enabled,
                updated_at = excluded.updated_at
            "#,
        )
        .bind(&spec.id)
        .bind(&spec.name)
        .bind(&spec.description)
        .bind(dsl_yaml)
        .bind(&cron_expr)
        .bind(&overlap_policy)
        .bind(enabled as i64)
        .bind(&now_str)
        .execute(&self.pool)
        .await?;

        self.maybe_record_flow_version(&spec.id, dsl_yaml, None, &now_str)
            .await?;

        self.get_flow(&spec.id)
            .await?
            .context("flow must exist immediately after upsert")
    }

    async fn maybe_record_flow_version(
        &self,
        flow_id: &str,
        dsl_yaml: &str,
        change_note: Option<&str>,
        now_str: &str,
    ) -> Result<()> {
        let latest = sqlx::query(
            "SELECT version_number, dsl_yaml FROM flow_versions WHERE flow_id = ?1 ORDER BY version_number DESC LIMIT 1",
        )
        .bind(flow_id)
        .fetch_optional(&self.pool)
        .await?;

        let next_version = match latest {
            Some(row) => {
                let prev_yaml: String = row.try_get("dsl_yaml")?;
                let prev_num: i64 = row.try_get("version_number")?;
                if prev_yaml == dsl_yaml && change_note.is_none() {
                    return Ok(());
                }
                prev_num + 1
            }
            None => 1,
        };

        sqlx::query(
            r#"
            INSERT INTO flow_versions (id, flow_id, version_number, dsl_yaml, change_note, created_at)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6)
            "#,
        )
        .bind(Uuid::new_v4().to_string())
        .bind(flow_id)
        .bind(next_version)
        .bind(dsl_yaml)
        .bind(change_note)
        .bind(now_str)
        .execute(&self.pool)
        .await?;

        Ok(())
    }

    pub async fn list_flow_versions(
        &self,
        flow_id: &str,
        limit: i64,
    ) -> Result<Vec<StoredFlowVersion>> {
        let rows = sqlx::query(
            r#"
            SELECT id, flow_id, version_number, dsl_yaml, change_note, created_at
            FROM flow_versions
            WHERE flow_id = ?1
            ORDER BY version_number DESC
            LIMIT ?2
            "#,
        )
        .bind(flow_id)
        .bind(limit.clamp(1, 200))
        .fetch_all(&self.pool)
        .await?;

        rows.into_iter().map(row_to_flow_version).collect()
    }

    pub async fn get_flow_version(
        &self,
        flow_id: &str,
        version_id: &str,
    ) -> Result<Option<StoredFlowVersion>> {
        let row = sqlx::query(
            r#"
            SELECT id, flow_id, version_number, dsl_yaml, change_note, created_at
            FROM flow_versions
            WHERE flow_id = ?1 AND id = ?2
            "#,
        )
        .bind(flow_id)
        .bind(version_id)
        .fetch_optional(&self.pool)
        .await?;

        row.map(row_to_flow_version).transpose()
    }

    pub async fn restore_flow_version(
        &self,
        flow_id: &str,
        version_id: &str,
    ) -> Result<Option<StoredFlow>> {
        let Some(ver) = self.get_flow_version(flow_id, version_id).await? else {
            return Ok(None);
        };
        let Some(existing) = self.get_flow(flow_id).await? else {
            return Ok(None);
        };
        let spec = parse_flow_yaml(&ver.dsl_yaml)?;
        let now_str = Utc::now().to_rfc3339();
        let cron_expr = spec.schedule.as_ref().map(|s| s.cron.clone());
        let overlap_policy = spec
            .schedule
            .as_ref()
            .map(|s| s.overlap_policy.clone())
            .unwrap_or_else(|| "skip_if_running".to_string());

        sqlx::query(
            r#"
            UPDATE flows
            SET name = ?2, description = ?3, dsl_yaml = ?4, cron_expr = ?5, overlap_policy = ?6, updated_at = ?7
            WHERE id = ?1
            "#,
        )
        .bind(flow_id)
        .bind(&spec.name)
        .bind(&spec.description)
        .bind(&ver.dsl_yaml)
        .bind(&cron_expr)
        .bind(&overlap_policy)
        .bind(&now_str)
        .execute(&self.pool)
        .await?;

        let note = format!("Restored from v{}", ver.version_number);
        self.maybe_record_flow_version(flow_id, &ver.dsl_yaml, Some(&note), &now_str)
            .await?;
        let _ = existing;
        self.get_flow(flow_id).await
    }

    pub async fn get_flow(&self, id: &str) -> Result<Option<StoredFlow>> {
        let row = sqlx::query(
            "SELECT id, name, description, dsl_yaml, cron_expr, overlap_policy, enabled, created_at, updated_at FROM flows WHERE id = ?1",
        )
        .bind(id)
        .fetch_optional(&self.pool)
        .await?;

        row.map(row_to_flow).transpose()
    }

    pub async fn list_flows(&self) -> Result<Vec<StoredFlow>> {
        let rows = sqlx::query(
            "SELECT id, name, description, dsl_yaml, cron_expr, overlap_policy, enabled, created_at, updated_at FROM flows ORDER BY updated_at DESC",
        )
        .fetch_all(&self.pool)
        .await?;

        rows.into_iter().map(row_to_flow).collect()
    }

    pub async fn delete_flow(&self, id: &str) -> Result<bool> {
        let res = sqlx::query("DELETE FROM flows WHERE id = ?1")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn save_run(&self, trigger_type: &str, result: &FlowRunResult) -> Result<()> {
        let status_str = run_status_str(result.status);
        let result_json = serde_json::to_string(result)?;
        sqlx::query(
            r#"
            INSERT INTO flow_runs (id, flow_id, trigger_type, status, duration_ms, started_at, finished_at, result_json)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
            "#,
        )
        .bind(&result.run_id)
        .bind(&result.flow_id)
        .bind(trigger_type)
        .bind(status_str)
        .bind(result.duration_ms as i64)
        .bind(result.started_at.to_rfc3339())
        .bind(result.finished_at.to_rfc3339())
        .bind(result_json)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn list_maintenance_windows(&self) -> Result<Vec<StoredMaintenanceWindow>> {
        let rows = sqlx::query(
            r#"
            SELECT id, name, flow_id, starts_at, ends_at, reason, enabled, created_at
            FROM maintenance_windows
            ORDER BY starts_at DESC
            "#,
        )
        .fetch_all(&self.pool)
        .await?;

        rows.into_iter()
            .map(|r| {
                let starts: String = r.try_get("starts_at")?;
                let ends: String = r.try_get("ends_at")?;
                let created: String = r.try_get("created_at")?;
                Ok(StoredMaintenanceWindow {
                    id: r.try_get("id")?,
                    name: r.try_get("name")?,
                    flow_id: r.try_get("flow_id")?,
                    starts_at: DateTime::parse_from_rfc3339(&starts)?.with_timezone(&Utc),
                    ends_at: DateTime::parse_from_rfc3339(&ends)?.with_timezone(&Utc),
                    reason: r.try_get("reason")?,
                    enabled: r.try_get::<i64, _>("enabled")? != 0,
                    created_at: DateTime::parse_from_rfc3339(&created)?.with_timezone(&Utc),
                })
            })
            .collect()
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn upsert_maintenance_window(
        &self,
        id: &str,
        name: &str,
        flow_id: Option<&str>,
        starts_at: DateTime<Utc>,
        ends_at: DateTime<Utc>,
        reason: Option<&str>,
        enabled: bool,
    ) -> Result<()> {
        let now = Utc::now().to_rfc3339();
        sqlx::query(
            r#"
            INSERT INTO maintenance_windows (id, name, flow_id, starts_at, ends_at, reason, enabled, created_at)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
            ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                flow_id = excluded.flow_id,
                starts_at = excluded.starts_at,
                ends_at = excluded.ends_at,
                reason = excluded.reason,
                enabled = excluded.enabled
            "#,
        )
        .bind(id)
        .bind(name)
        .bind(flow_id)
        .bind(starts_at.to_rfc3339())
        .bind(ends_at.to_rfc3339())
        .bind(reason)
        .bind(if enabled { 1i64 } else { 0i64 })
        .bind(now)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn delete_maintenance_window(&self, id: &str) -> Result<bool> {
        let res = sqlx::query("DELETE FROM maintenance_windows WHERE id = ?1")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn find_active_maintenance_window(
        &self,
        flow_id: &str,
        now: DateTime<Utc>,
    ) -> Result<Option<StoredMaintenanceWindow>> {
        let windows = self.list_maintenance_windows().await?;
        Ok(windows.into_iter().find(|w| {
            w.enabled
                && w.starts_at <= now
                && w.ends_at >= now
                && w.flow_id
                    .as_deref()
                    .map(|fid| fid == flow_id)
                    .unwrap_or(true)
        }))
    }

    pub async fn list_runs(&self, flow_id: &str, limit: i64) -> Result<Vec<StoredRunSummary>> {
        let rows = sqlx::query(
            r#"
            SELECT id, flow_id, trigger_type, status, duration_ms, started_at, finished_at
            FROM flow_runs
            WHERE flow_id = ?1
            ORDER BY started_at DESC
            LIMIT ?2
            "#,
        )
        .bind(flow_id)
        .bind(limit)
        .fetch_all(&self.pool)
        .await?;

        rows.into_iter()
            .map(|r| {
                let started: String = r.try_get("started_at")?;
                let finished: String = r.try_get("finished_at")?;
                Ok(StoredRunSummary {
                    id: r.try_get("id")?,
                    flow_id: r.try_get("flow_id")?,
                    trigger_type: r.try_get("trigger_type")?,
                    status: r.try_get("status")?,
                    duration_ms: r.try_get("duration_ms")?,
                    started_at: DateTime::parse_from_rfc3339(&started)?.with_timezone(&Utc),
                    finished_at: DateTime::parse_from_rfc3339(&finished)?.with_timezone(&Utc),
                })
            })
            .collect()
    }

    pub async fn get_run(&self, run_id: &str) -> Result<Option<FlowRunResult>> {
        let row = sqlx::query("SELECT result_json FROM flow_runs WHERE id = ?1")
            .bind(run_id)
            .fetch_optional(&self.pool)
            .await?;

        match row {
            Some(r) => {
                let raw: String = r.try_get("result_json")?;
                let parsed: FlowRunResult = serde_json::from_str(&raw)?;
                Ok(Some(parsed))
            }
            None => Ok(None),
        }
    }

    /// Return the most recent `PASSED` run for `flow_id` that started strictly before `before_started_at`.
    pub async fn get_last_passed_run(
        &self,
        flow_id: &str,
        before_started_at: DateTime<Utc>,
    ) -> Result<Option<FlowRunResult>> {
        let row = sqlx::query(
            r#"
            SELECT result_json FROM flow_runs
            WHERE flow_id = ?1 AND UPPER(status) = 'PASSED' AND started_at < ?2
            ORDER BY started_at DESC
            LIMIT 1
            "#,
        )
        .bind(flow_id)
        .bind(before_started_at.to_rfc3339())
        .fetch_optional(&self.pool)
        .await?;

        match row {
            Some(r) => {
                let raw: String = r.try_get("result_json")?;
                let parsed: FlowRunResult = serde_json::from_str(&raw)?;
                Ok(Some(parsed))
            }
            None => Ok(None),
        }
    }

    /// Delete run records older than `retention_days` (default 30 days in production).
    pub async fn prune_old_runs(&self, retention_days: i64) -> Result<u64> {
        let cutoff = (Utc::now() - Duration::days(retention_days)).to_rfc3339();
        let res = sqlx::query("DELETE FROM flow_runs WHERE started_at < ?1")
            .bind(cutoff)
            .execute(&self.pool)
            .await?;
        Ok(res.rows_affected())
    }

    /// Prune old run records using separate retention windows for passed vs failed/error runs,
    /// clean up orphaned alert events, and run lightweight SQLite WAL/vacuum maintenance.
    pub async fn prune_runs(&self, policy: RetentionPolicy) -> Result<PruneReport> {
        let passed_cutoff = (Utc::now() - Duration::days(policy.passed_days.max(1))).to_rfc3339();
        let failed_cutoff = (Utc::now() - Duration::days(policy.failed_days.max(1))).to_rfc3339();

        let passed_res = sqlx::query(
            "DELETE FROM flow_runs WHERE UPPER(status) = 'PASSED' AND started_at < ?1",
        )
        .bind(&passed_cutoff)
        .execute(&self.pool)
        .await?;

        let failed_res = sqlx::query(
            "DELETE FROM flow_runs WHERE UPPER(status) != 'PASSED' AND started_at < ?1",
        )
        .bind(&failed_cutoff)
        .execute(&self.pool)
        .await?;

        let alert_res = sqlx::query(
            "DELETE FROM alert_events WHERE sent_at < ?1 AND flow_run_id NOT IN (SELECT id FROM flow_runs)",
        )
        .bind(&failed_cutoff)
        .execute(&self.pool)
        .await?;

        // Lightweight maintenance to keep WAL & freelist pages bounded without blocking
        let _ = sqlx::query("PRAGMA incremental_vacuum(200);")
            .execute(&self.pool)
            .await;
        let _ = sqlx::query("PRAGMA wal_checkpoint(PASSIVE);")
            .execute(&self.pool)
            .await;
        let _ = sqlx::query("PRAGMA optimize;")
            .execute(&self.pool)
            .await;

        Ok(PruneReport {
            deleted_passed_runs: passed_res.rows_affected(),
            deleted_failed_runs: failed_res.rows_affected(),
            deleted_alert_events: alert_res.rows_affected(),
        })
    }

    pub async fn get_flow_metrics(&self, flow_id: &str, window_hours: i64) -> Result<FlowMetrics> {
        let hours = window_hours.max(1);
        let cutoff = Utc::now() - Duration::hours(hours);
        let rows = sqlx::query(
            "SELECT status, duration_ms, started_at FROM flow_runs WHERE flow_id = ?1",
        )
        .bind(flow_id)
        .fetch_all(&self.pool)
        .await?;

        let mut total_runs = 0usize;
        let mut passed_runs = 0usize;
        let mut failed_runs = 0usize;
        let mut durations: Vec<i64> = Vec::new();

        for r in rows {
            let started_raw: String = r.try_get("started_at")?;
            let started_at = DateTime::parse_from_rfc3339(&started_raw)?.with_timezone(&Utc);
            if started_at < cutoff {
                continue;
            }
            let status: String = r.try_get("status")?;
            let duration_ms: i64 = r.try_get("duration_ms")?;
            total_runs += 1;
            if status.eq_ignore_ascii_case("PASSED") {
                passed_runs += 1;
            } else if status.eq_ignore_ascii_case("FAILED") || status.eq_ignore_ascii_case("ERROR")
            {
                failed_runs += 1;
            }
            durations.push(duration_ms.max(0));
        }

        durations.sort_unstable();

        let (uptime_pct, p50_ms, p95_ms, avg_ms) = if total_runs == 0 {
            (None, None, None, None)
        } else {
            let uptime = ((passed_runs as f64 / total_runs as f64) * 1000.0).round() / 10.0;
            let sum: i64 = durations.iter().sum();
            let avg = (sum as f64 / total_runs as f64).round() as i64;
            (
                Some(uptime),
                Some(percentile_ms(&durations, 0.50)),
                Some(percentile_ms(&durations, 0.95)),
                Some(avg),
            )
        };

        Ok(FlowMetrics {
            flow_id: flow_id.to_string(),
            window_hours: hours,
            total_runs,
            passed_runs,
            failed_runs,
            uptime_pct,
            p50_ms,
            p95_ms,
            avg_ms,
        })
    }

    pub async fn get_public_status(
        &self,
        window_hours: i64,
        max_ticks: i64,
    ) -> Result<PublicStatusSummary> {
        let flows = self.list_flows().await?;
        let mut entries = Vec::with_capacity(flows.len());
        let mut has_outage = false;
        let mut has_degraded = false;
        let mut has_operational = false;

        for flow in flows {
            let metrics = self.get_flow_metrics(&flow.id, window_hours).await?;
            let in_maintenance = self
                .find_active_maintenance_window(&flow.id, Utc::now())
                .await?
                .is_some();
            let mut recent = self.list_runs(&flow.id, max_ticks.clamp(1, 60)).await?;
            let latest_status = recent.first().map(|r| r.status.clone());
            let last_run_at = recent.first().map(|r| r.started_at);
            recent.reverse();

            let ticks: Vec<StatusHistoryTick> = recent
                .into_iter()
                .map(|r| StatusHistoryTick {
                    run_id: r.id,
                    status: r.status,
                    duration_ms: r.duration_ms,
                    started_at: r.started_at,
                })
                .collect();

            let current_status = match latest_status.as_deref() {
                None => "unknown",
                Some(s) if s.eq_ignore_ascii_case("FAILED") || s.eq_ignore_ascii_case("ERROR") => {
                    has_outage = true;
                    "outage"
                }
                Some(_) if metrics.uptime_pct.is_some_and(|u| u < 99.0) => {
                    has_degraded = true;
                    "degraded"
                }
                Some(_) => {
                    has_operational = true;
                    "operational"
                }
            };

            entries.push(FlowStatusEntry {
                flow_id: flow.id,
                name: flow.name,
                description: flow.description,
                cron_expr: flow.cron_expr,
                enabled: flow.enabled,
                current_status: current_status.to_string(),
                in_maintenance,
                uptime_pct: metrics.uptime_pct,
                p95_ms: metrics.p95_ms,
                last_run_at,
                recent_runs: ticks,
            });
        }

        let overall_status = if has_outage {
            "outage"
        } else if has_degraded {
            "degraded"
        } else if has_operational {
            "operational"
        } else {
            "unknown"
        };

        let branding = self.get_status_page_config().await?;
        let incidents = if branding.show_incidents {
            self.list_incidents(10, true).await?
        } else {
            Vec::new()
        };

        Ok(PublicStatusSummary {
            overall_status: overall_status.to_string(),
            window_hours: window_hours.max(1),
            generated_at: Utc::now(),
            branding,
            incidents,
            flows: entries,
        })
    }

    pub async fn upsert_alert_channel(
        &self,
        id: &str,
        name: &str,
        channel_type: &str,
        config_json: &serde_json::Value,
        enabled: bool,
    ) -> Result<()> {
        let now_str = Utc::now().to_rfc3339();
        let config_str = serde_json::to_string(config_json)?;
        sqlx::query(
            r#"
            INSERT INTO alert_channels (id, name, channel_type, config_json, enabled, created_at)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6)
            ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                channel_type = excluded.channel_type,
                config_json = excluded.config_json,
                enabled = excluded.enabled
            "#,
        )
        .bind(id)
        .bind(name)
        .bind(channel_type)
        .bind(config_str)
        .bind(enabled as i64)
        .bind(now_str)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn list_alert_channels(&self) -> Result<Vec<StoredAlertChannel>> {
        let rows = sqlx::query(
            "SELECT id, name, channel_type, config_json, enabled, created_at FROM alert_channels ORDER BY created_at DESC",
        )
        .fetch_all(&self.pool)
        .await?;

        rows.into_iter().map(row_to_alert_channel).collect()
    }

    pub async fn get_alert_channel(&self, id: &str) -> Result<Option<StoredAlertChannel>> {
        let row = sqlx::query(
            "SELECT id, name, channel_type, config_json, enabled, created_at FROM alert_channels WHERE id = ?1",
        )
        .bind(id)
        .fetch_optional(&self.pool)
        .await?;

        row.map(row_to_alert_channel).transpose()
    }

    pub async fn upsert_alert_rule(
        &self,
        id: &str,
        flow_id: &str,
        channel_id: &str,
        threshold: i64,
        enabled: bool,
    ) -> Result<()> {
        sqlx::query(
            r#"
            INSERT INTO alert_rules (id, flow_id, channel_id, consecutive_failures_threshold, consecutive_failures_count, last_state, enabled)
            VALUES (?1, ?2, ?3, ?4, 0, 'PASS', ?5)
            ON CONFLICT(id) DO UPDATE SET
                flow_id = excluded.flow_id,
                channel_id = excluded.channel_id,
                consecutive_failures_threshold = excluded.consecutive_failures_threshold,
                enabled = excluded.enabled
            "#,
        )
        .bind(id)
        .bind(flow_id)
        .bind(channel_id)
        .bind(threshold)
        .bind(enabled as i64)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn list_alert_rules_for_flow(&self, flow_id: &str) -> Result<Vec<StoredAlertRule>> {
        let rows = sqlx::query(
            r#"
            SELECT id, flow_id, channel_id, consecutive_failures_threshold, consecutive_failures_count, last_state, enabled
            FROM alert_rules
            WHERE flow_id = ?1 AND enabled = 1
            "#,
        )
        .bind(flow_id)
        .fetch_all(&self.pool)
        .await?;

        rows.into_iter()
            .map(|r| {
                Ok(StoredAlertRule {
                    id: r.try_get("id")?,
                    flow_id: r.try_get("flow_id")?,
                    channel_id: r.try_get("channel_id")?,
                    consecutive_failures_threshold: r.try_get("consecutive_failures_threshold")?,
                    consecutive_failures_count: r.try_get("consecutive_failures_count")?,
                    last_state: r.try_get("last_state")?,
                    enabled: r.try_get::<i64, _>("enabled")? != 0,
                })
            })
            .collect()
    }

    pub async fn update_alert_rule_state(
        &self,
        rule_id: &str,
        consecutive_count: i64,
        last_state: &str,
    ) -> Result<()> {
        sqlx::query(
            "UPDATE alert_rules SET consecutive_failures_count = ?1, last_state = ?2 WHERE id = ?3",
        )
        .bind(consecutive_count)
        .bind(last_state)
        .bind(rule_id)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn record_alert_event(&self, event: &StoredAlertEvent) -> Result<()> {
        sqlx::query(
            r#"
            INSERT INTO alert_events (id, alert_rule_id, flow_run_id, event_type, delivery_status, error_message, sent_at)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
            "#,
        )
        .bind(&event.id)
        .bind(&event.alert_rule_id)
        .bind(&event.flow_run_id)
        .bind(&event.event_type)
        .bind(&event.delivery_status)
        .bind(&event.error_message)
        .bind(event.sent_at.to_rfc3339())
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn list_alert_rules(&self) -> Result<Vec<StoredAlertRule>> {
        let rows = sqlx::query(
            r#"
            SELECT id, flow_id, channel_id, consecutive_failures_threshold, consecutive_failures_count, last_state, enabled
            FROM alert_rules
            ORDER BY flow_id ASC
            "#,
        )
        .fetch_all(&self.pool)
        .await?;

        rows.into_iter()
            .map(|r| {
                Ok(StoredAlertRule {
                    id: r.try_get("id")?,
                    flow_id: r.try_get("flow_id")?,
                    channel_id: r.try_get("channel_id")?,
                    consecutive_failures_threshold: r.try_get("consecutive_failures_threshold")?,
                    consecutive_failures_count: r.try_get("consecutive_failures_count")?,
                    last_state: r.try_get("last_state")?,
                    enabled: r.try_get::<i64, _>("enabled")? != 0,
                })
            })
            .collect()
    }

    pub async fn delete_alert_channel(&self, id: &str) -> Result<bool> {
        let res = sqlx::query("DELETE FROM alert_channels WHERE id = ?1")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn delete_alert_rule(&self, id: &str) -> Result<bool> {
        let res = sqlx::query("DELETE FROM alert_rules WHERE id = ?1")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(res.rows_affected() > 0)
    }

    /// Upsert an environment. `secrets_patch` merges keys: `Some(val)` sets/updates, `None` deletes.
    pub async fn upsert_environment(
        &self,
        name: &str,
        variables: &HashMap<String, String>,
        secrets_patch: &HashMap<String, Option<String>>,
        is_default: bool,
    ) -> Result<StoredEnvironmentPublic> {
        let existing_blob: Option<String> =
            sqlx::query_scalar("SELECT secrets_encrypted_blob FROM environments WHERE name = ?1")
                .bind(name)
                .fetch_optional(&self.pool)
                .await?;

        let mut merged_secrets = match existing_blob {
            Some(blob) => self.vault.decrypt_map(&blob)?,
            None => HashMap::new(),
        };
        for (k, maybe_val) in secrets_patch {
            match maybe_val {
                Some(v) => {
                    merged_secrets.insert(k.clone(), v.clone());
                }
                None => {
                    merged_secrets.remove(k);
                }
            }
        }

        if is_default {
            sqlx::query("UPDATE environments SET is_default = 0")
                .execute(&self.pool)
                .await?;
        }

        let now = Utc::now();
        let vars_json = serde_json::to_string(variables)?;
        let encrypted_blob = self.vault.encrypt_map(&merged_secrets)?;

        sqlx::query(
            r#"
            INSERT INTO environments (name, variables_json, secrets_encrypted_blob, is_default, updated_at)
            VALUES (?1, ?2, ?3, ?4, ?5)
            ON CONFLICT(name) DO UPDATE SET
                variables_json = excluded.variables_json,
                secrets_encrypted_blob = excluded.secrets_encrypted_blob,
                is_default = excluded.is_default,
                updated_at = excluded.updated_at
            "#,
        )
        .bind(name)
        .bind(vars_json)
        .bind(encrypted_blob)
        .bind(is_default as i64)
        .bind(now.to_rfc3339())
        .execute(&self.pool)
        .await?;

        let mut secret_keys: Vec<String> = merged_secrets.keys().cloned().collect();
        secret_keys.sort();
        Ok(StoredEnvironmentPublic {
            name: name.to_string(),
            variables: variables.clone(),
            secret_keys,
            is_default,
            updated_at: now,
        })
    }

    pub async fn list_environments(&self) -> Result<Vec<StoredEnvironmentPublic>> {
        let rows = sqlx::query(
            "SELECT name, variables_json, secrets_encrypted_blob, is_default, updated_at FROM environments ORDER BY is_default DESC, name ASC",
        )
        .fetch_all(&self.pool)
        .await?;

        rows.into_iter()
            .map(|r| {
                let vars_raw: String = r.try_get("variables_json")?;
                let blob: String = r.try_get("secrets_encrypted_blob")?;
                let updated: String = r.try_get("updated_at")?;
                let variables: HashMap<String, String> = serde_json::from_str(&vars_raw)?;
                let secrets = self.vault.decrypt_map(&blob)?;
                let mut secret_keys: Vec<String> = secrets.keys().cloned().collect();
                secret_keys.sort();
                Ok(StoredEnvironmentPublic {
                    name: r.try_get("name")?,
                    variables,
                    secret_keys,
                    is_default: r.try_get::<i64, _>("is_default")? != 0,
                    updated_at: DateTime::parse_from_rfc3339(&updated)?.with_timezone(&Utc),
                })
            })
            .collect()
    }

    pub async fn delete_environment(&self, name: &str) -> Result<bool> {
        let res = sqlx::query("DELETE FROM environments WHERE name = ?1")
            .bind(name)
            .execute(&self.pool)
            .await?;
        Ok(res.rows_affected() > 0)
    }

    /// Resolve the default environment's variables and decrypted secrets (or empty maps if none).
    pub async fn resolve_default_environment(
        &self,
    ) -> Result<(HashMap<String, String>, HashMap<String, String>)> {
        let row = sqlx::query(
            "SELECT variables_json, secrets_encrypted_blob FROM environments WHERE is_default = 1 LIMIT 1",
        )
        .fetch_optional(&self.pool)
        .await?;

        match row {
            Some(r) => {
                let vars_raw: String = r.try_get("variables_json")?;
                let blob: String = r.try_get("secrets_encrypted_blob")?;
                let vars: HashMap<String, String> = serde_json::from_str(&vars_raw)?;
                let secrets = self.vault.decrypt_map(&blob)?;
                Ok((vars, secrets))
            }
            None => Ok((HashMap::new(), HashMap::new())),
        }
    }

    pub async fn list_incidents(
        &self,
        limit: i64,
        include_resolved: bool,
    ) -> Result<Vec<StoredIncident>> {
        let sql = if include_resolved {
            r#"
            SELECT i.id, i.flow_id, f.name AS flow_name, i.title, i.status, i.severity, i.started_at, i.resolved_at, i.updated_at
            FROM incidents i
            LEFT JOIN flows f ON f.id = i.flow_id
            ORDER BY CASE WHEN i.status = 'resolved' THEN 1 ELSE 0 END ASC, i.started_at DESC
            LIMIT ?1
            "#
        } else {
            r#"
            SELECT i.id, i.flow_id, f.name AS flow_name, i.title, i.status, i.severity, i.started_at, i.resolved_at, i.updated_at
            FROM incidents i
            LEFT JOIN flows f ON f.id = i.flow_id
            WHERE i.status != 'resolved'
            ORDER BY i.started_at DESC
            LIMIT ?1
            "#
        };
        let rows = sqlx::query(sql)
            .bind(limit.clamp(1, 200))
            .fetch_all(&self.pool)
            .await?;

        let mut incidents = Vec::with_capacity(rows.len());
        for r in rows {
            let mut inc = row_to_incident(r)?;
            inc.updates = self.list_incident_updates(&inc.id).await?;
            incidents.push(inc);
        }
        Ok(incidents)
    }

    pub async fn get_incident(&self, incident_id: &str) -> Result<Option<StoredIncident>> {
        let row = sqlx::query(
            r#"
            SELECT i.id, i.flow_id, f.name AS flow_name, i.title, i.status, i.severity, i.started_at, i.resolved_at, i.updated_at
            FROM incidents i
            LEFT JOIN flows f ON f.id = i.flow_id
            WHERE i.id = ?1
            "#,
        )
        .bind(incident_id)
        .fetch_optional(&self.pool)
        .await?;

        match row {
            Some(r) => {
                let mut inc = row_to_incident(r)?;
                inc.updates = self.list_incident_updates(&inc.id).await?;
                Ok(Some(inc))
            }
            None => Ok(None),
        }
    }

    pub async fn find_open_incident_for_flow(
        &self,
        flow_id: &str,
    ) -> Result<Option<StoredIncident>> {
        let row = sqlx::query(
            r#"
            SELECT i.id, i.flow_id, f.name AS flow_name, i.title, i.status, i.severity, i.started_at, i.resolved_at, i.updated_at
            FROM incidents i
            LEFT JOIN flows f ON f.id = i.flow_id
            WHERE i.flow_id = ?1 AND i.status != 'resolved'
            ORDER BY i.started_at DESC
            LIMIT 1
            "#,
        )
        .bind(flow_id)
        .fetch_optional(&self.pool)
        .await?;

        match row {
            Some(r) => {
                let mut inc = row_to_incident(r)?;
                inc.updates = self.list_incident_updates(&inc.id).await?;
                Ok(Some(inc))
            }
            None => Ok(None),
        }
    }

    async fn list_incident_updates(&self, incident_id: &str) -> Result<Vec<StoredIncidentUpdate>> {
        let rows = sqlx::query(
            r#"
            SELECT id, incident_id, status, message, created_at
            FROM incident_updates
            WHERE incident_id = ?1
            ORDER BY created_at ASC
            "#,
        )
        .bind(incident_id)
        .fetch_all(&self.pool)
        .await?;

        rows.into_iter()
            .map(|r| {
                let created: String = r.try_get("created_at")?;
                Ok(StoredIncidentUpdate {
                    id: r.try_get("id")?,
                    incident_id: r.try_get("incident_id")?,
                    status: r.try_get("status")?,
                    message: r.try_get("message")?,
                    created_at: DateTime::parse_from_rfc3339(&created)?.with_timezone(&Utc),
                })
            })
            .collect()
    }

    pub async fn create_incident(
        &self,
        flow_id: &str,
        title: &str,
        severity: &str,
        message: &str,
    ) -> Result<StoredIncident> {
        let id = Uuid::new_v4().to_string();
        let now_str = Utc::now().to_rfc3339();
        let norm_sev = match severity {
            "minor" | "major" | "critical" => severity,
            _ => "major",
        };
        sqlx::query(
            r#"
            INSERT INTO incidents (id, flow_id, title, status, severity, started_at, resolved_at, updated_at)
            VALUES (?1, ?2, ?3, 'investigating', ?4, ?5, NULL, ?5)
            "#,
        )
        .bind(&id)
        .bind(flow_id)
        .bind(title)
        .bind(norm_sev)
        .bind(&now_str)
        .execute(&self.pool)
        .await?;

        sqlx::query(
            r#"
            INSERT INTO incident_updates (id, incident_id, status, message, created_at)
            VALUES (?1, ?2, 'investigating', ?3, ?4)
            "#,
        )
        .bind(Uuid::new_v4().to_string())
        .bind(&id)
        .bind(message)
        .bind(&now_str)
        .execute(&self.pool)
        .await?;

        self.get_incident(&id)
            .await?
            .context("incident must exist immediately after create")
    }

    pub async fn add_incident_update(
        &self,
        incident_id: &str,
        status: &str,
        message: &str,
    ) -> Result<Option<StoredIncident>> {
        if self.get_incident(incident_id).await?.is_none() {
            return Ok(None);
        }
        let now_str = Utc::now().to_rfc3339();
        let norm_status = match status {
            "investigating" | "identified" | "monitoring" | "resolved" => status,
            _ => "investigating",
        };
        let resolved_at: Option<&str> = if norm_status == "resolved" {
            Some(now_str.as_str())
        } else {
            None
        };

        sqlx::query(
            r#"
            INSERT INTO incident_updates (id, incident_id, status, message, created_at)
            VALUES (?1, ?2, ?3, ?4, ?5)
            "#,
        )
        .bind(Uuid::new_v4().to_string())
        .bind(incident_id)
        .bind(norm_status)
        .bind(message)
        .bind(&now_str)
        .execute(&self.pool)
        .await?;

        sqlx::query(
            r#"
            UPDATE incidents
            SET status = ?2, resolved_at = ?3, updated_at = ?4
            WHERE id = ?1
            "#,
        )
        .bind(incident_id)
        .bind(norm_status)
        .bind(resolved_at)
        .bind(&now_str)
        .execute(&self.pool)
        .await?;

        self.get_incident(incident_id).await
    }

    pub async fn delete_incident(&self, incident_id: &str) -> Result<bool> {
        let res = sqlx::query("DELETE FROM incidents WHERE id = ?1")
            .bind(incident_id)
            .execute(&self.pool)
            .await?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn get_status_page_config(&self) -> Result<StatusPageConfig> {
        let raw: Option<String> =
            sqlx::query_scalar("SELECT value_json FROM app_settings WHERE key = 'status_page'")
                .fetch_optional(&self.pool)
                .await?;
        match raw {
            Some(json_str) => Ok(serde_json::from_str(&json_str).unwrap_or_default()),
            None => Ok(StatusPageConfig::default()),
        }
    }

    pub async fn save_status_page_config(&self, cfg: &StatusPageConfig) -> Result<()> {
        let now_str = Utc::now().to_rfc3339();
        let json_str = serde_json::to_string(cfg)?;
        sqlx::query(
            r#"
            INSERT INTO app_settings (key, value_json, updated_at)
            VALUES ('status_page', ?1, ?2)
            ON CONFLICT(key) DO UPDATE SET
                value_json = excluded.value_json,
                updated_at = excluded.updated_at
            "#,
        )
        .bind(json_str)
        .bind(now_str)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn get_observability_config(&self) -> Result<ObservabilityConfig> {
        let raw: Option<String> =
            sqlx::query_scalar("SELECT value_json FROM app_settings WHERE key = 'observability'")
                .fetch_optional(&self.pool)
                .await?;
        match raw {
            Some(json_str) => Ok(serde_json::from_str(&json_str).unwrap_or_default()),
            None => Ok(ObservabilityConfig::default()),
        }
    }

    pub async fn save_observability_config(&self, cfg: &ObservabilityConfig) -> Result<()> {
        let now_str = Utc::now().to_rfc3339();
        let json_str = serde_json::to_string(cfg)?;
        sqlx::query(
            r#"
            INSERT INTO app_settings (key, value_json, updated_at)
            VALUES ('observability', ?1, ?2)
            ON CONFLICT(key) DO UPDATE SET
                value_json = excluded.value_json,
                updated_at = excluded.updated_at
            "#,
        )
        .bind(json_str)
        .bind(now_str)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn record_audit_log(
        &self,
        action: &str,
        resource_type: &str,
        resource_id: &str,
        actor: &str,
        details: Option<serde_json::Value>,
    ) -> Result<()> {
        let now_str = Utc::now().to_rfc3339();
        let details_str = details.map(|v| serde_json::to_string(&v)).transpose()?;
        sqlx::query(
            r#"
            INSERT INTO audit_logs (id, action, resource_type, resource_id, actor, details_json, created_at)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
            "#,
        )
        .bind(Uuid::new_v4().to_string())
        .bind(action)
        .bind(resource_type)
        .bind(resource_id)
        .bind(actor)
        .bind(details_str)
        .bind(now_str)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn list_audit_logs(
        &self,
        limit: i64,
        resource_type: Option<&str>,
    ) -> Result<Vec<StoredAuditLog>> {
        let rows = if let Some(rt) = resource_type.filter(|s| !s.trim().is_empty()) {
            sqlx::query(
                r#"
                SELECT id, action, resource_type, resource_id, actor, details_json, created_at
                FROM audit_logs
                WHERE resource_type = ?1
                ORDER BY created_at DESC
                LIMIT ?2
                "#,
            )
            .bind(rt)
            .bind(limit.clamp(1, 500))
            .fetch_all(&self.pool)
            .await?
        } else {
            sqlx::query(
                r#"
                SELECT id, action, resource_type, resource_id, actor, details_json, created_at
                FROM audit_logs
                ORDER BY created_at DESC
                LIMIT ?1
                "#,
            )
            .bind(limit.clamp(1, 500))
            .fetch_all(&self.pool)
            .await?
        };

        rows.into_iter()
            .map(|r| {
                let created: String = r.try_get("created_at")?;
                let details_raw: Option<String> = r.try_get("details_json")?;
                let details_json = details_raw
                    .map(|s| serde_json::from_str(&s))
                    .transpose()?;
                Ok(StoredAuditLog {
                    id: r.try_get("id")?,
                    action: r.try_get("action")?,
                    resource_type: r.try_get("resource_type")?,
                    resource_id: r.try_get("resource_id")?,
                    actor: r.try_get("actor")?,
                    details_json,
                    created_at: DateTime::parse_from_rfc3339(&created)?.with_timezone(&Utc),
                })
            })
            .collect()
    }

    pub async fn list_heartbeats(&self) -> Result<Vec<StoredHeartbeat>> {
        let rows = sqlx::query(
            r#"
            SELECT id, name, token, expected_interval_secs, grace_period_secs,
                   last_ping_at, status, notify_channels, created_at
            FROM heartbeats
            ORDER BY created_at DESC
            "#,
        )
        .fetch_all(&self.pool)
        .await?;
        rows.into_iter().map(row_to_heartbeat).collect()
    }

    pub async fn create_heartbeat(
        &self,
        name: &str,
        expected_interval_secs: i64,
        grace_period_secs: i64,
        notify_channels: Vec<String>,
    ) -> Result<StoredHeartbeat> {
        let id = Uuid::new_v4().to_string();
        let token = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
        let now = Utc::now();
        let now_str = now.to_rfc3339();
        let interval = expected_interval_secs.max(10);
        let grace = grace_period_secs.max(0);
        let channels_json = serde_json::to_string(&notify_channels)?;

        sqlx::query(
            r#"
            INSERT INTO heartbeats (
                id, name, token, expected_interval_secs, grace_period_secs,
                last_ping_at, status, notify_channels, created_at
            )
            VALUES (?1, ?2, ?3, ?4, ?5, NULL, 'PENDING', ?6, ?7)
            "#,
        )
        .bind(&id)
        .bind(name.trim())
        .bind(&token)
        .bind(interval)
        .bind(grace)
        .bind(channels_json)
        .bind(now_str)
        .execute(&self.pool)
        .await?;

        Ok(StoredHeartbeat {
            id,
            name: name.trim().to_string(),
            token,
            expected_interval_secs: interval,
            grace_period_secs: grace,
            last_ping_at: None,
            status: "PENDING".to_string(),
            notify_channels,
            created_at: now,
        })
    }

    pub async fn delete_heartbeat(&self, id: &str) -> Result<bool> {
        let res = sqlx::query("DELETE FROM heartbeats WHERE id = ?1")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(res.rows_affected() > 0)
    }

    /// Record a passive ping for `token`. Returns `Some((heartbeat, recovered_from_down))`.
    pub async fn ping_heartbeat_by_token(
        &self,
        token: &str,
    ) -> Result<Option<(StoredHeartbeat, bool)>> {
        let existing = sqlx::query(
            r#"
            SELECT id, name, token, expected_interval_secs, grace_period_secs,
                   last_ping_at, status, notify_channels, created_at
            FROM heartbeats
            WHERE token = ?1
            "#,
        )
        .bind(token)
        .fetch_optional(&self.pool)
        .await?;

        let Some(row) = existing else {
            return Ok(None);
        };
        let mut hb = row_to_heartbeat(row)?;
        let recovered = hb.status == "DOWN";
        let now = Utc::now();
        let now_str = now.to_rfc3339();

        sqlx::query("UPDATE heartbeats SET last_ping_at = ?1, status = 'UP' WHERE id = ?2")
            .bind(&now_str)
            .bind(&hb.id)
            .execute(&self.pool)
            .await?;

        hb.last_ping_at = Some(now);
        hb.status = "UP".to_string();
        Ok(Some((hb, recovered)))
    }

    /// Transition any non-DOWN heartbeat whose `last_ping_at + expected_interval + grace_period < now`
    /// to `DOWN` and return the newly transitioned heartbeats.
    pub async fn check_overdue_heartbeats(
        &self,
        now: DateTime<Utc>,
    ) -> Result<Vec<StoredHeartbeat>> {
        let all = self.list_heartbeats().await?;
        let mut newly_down = Vec::new();
        for mut hb in all {
            if hb.status == "DOWN" {
                continue;
            }
            let Some(last_ping) = hb.last_ping_at else {
                continue;
            };
            let deadline = last_ping
                + Duration::seconds(hb.expected_interval_secs)
                + Duration::seconds(hb.grace_period_secs);
            if now > deadline {
                let res = sqlx::query(
                    "UPDATE heartbeats SET status = 'DOWN' WHERE id = ?1 AND status != 'DOWN'",
                )
                .bind(&hb.id)
                .execute(&self.pool)
                .await?;
                if res.rows_affected() > 0 {
                    hb.status = "DOWN".to_string();
                    newly_down.push(hb);
                }
            }
        }
        Ok(newly_down)
    }

    /// Set a heartbeat's `last_ping_at` explicitly (primarily for tests).
    pub async fn set_heartbeat_last_ping(
        &self,
        id: &str,
        last_ping_at: DateTime<Utc>,
        status: &str,
    ) -> Result<()> {
        sqlx::query("UPDATE heartbeats SET last_ping_at = ?1, status = ?2 WHERE id = ?3")
            .bind(last_ping_at.to_rfc3339())
            .bind(status)
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }
}

fn row_to_heartbeat(r: sqlx::sqlite::SqliteRow) -> Result<StoredHeartbeat> {
    let created: String = r.try_get("created_at")?;
    let last_ping_raw: Option<String> = r.try_get("last_ping_at")?;
    let channels_raw: String = r.try_get("notify_channels")?;
    let last_ping_at = match last_ping_raw {
        Some(s) => Some(DateTime::parse_from_rfc3339(&s)?.with_timezone(&Utc)),
        None => None,
    };
    Ok(StoredHeartbeat {
        id: r.try_get("id")?,
        name: r.try_get("name")?,
        token: r.try_get("token")?,
        expected_interval_secs: r.try_get("expected_interval_secs")?,
        grace_period_secs: r.try_get("grace_period_secs")?,
        last_ping_at,
        status: r.try_get("status")?,
        notify_channels: serde_json::from_str(&channels_raw).unwrap_or_default(),
        created_at: DateTime::parse_from_rfc3339(&created)?.with_timezone(&Utc),
    })
}

fn row_to_flow_version(r: sqlx::sqlite::SqliteRow) -> Result<StoredFlowVersion> {
    let created: String = r.try_get("created_at")?;
    Ok(StoredFlowVersion {
        id: r.try_get("id")?,
        flow_id: r.try_get("flow_id")?,
        version_number: r.try_get("version_number")?,
        dsl_yaml: r.try_get("dsl_yaml")?,
        change_note: r.try_get("change_note")?,
        created_at: DateTime::parse_from_rfc3339(&created)?.with_timezone(&Utc),
    })
}

fn row_to_incident(r: sqlx::sqlite::SqliteRow) -> Result<StoredIncident> {
    let started: String = r.try_get("started_at")?;
    let resolved: Option<String> = r.try_get("resolved_at")?;
    let updated: String = r.try_get("updated_at")?;
    Ok(StoredIncident {
        id: r.try_get("id")?,
        flow_id: r.try_get("flow_id")?,
        flow_name: r.try_get("flow_name")?,
        title: r.try_get("title")?,
        status: r.try_get("status")?,
        severity: r.try_get("severity")?,
        started_at: DateTime::parse_from_rfc3339(&started)?.with_timezone(&Utc),
        resolved_at: resolved
            .map(|s| DateTime::parse_from_rfc3339(&s).map(|dt| dt.with_timezone(&Utc)))
            .transpose()?,
        updated_at: DateTime::parse_from_rfc3339(&updated)?.with_timezone(&Utc),
        updates: Vec::new(),
    })
}

fn run_status_str(status: RunStatus) -> &'static str {
    match status {
        RunStatus::Passed => "PASSED",
        RunStatus::Failed => "FAILED",
        RunStatus::Skipped => "SKIPPED",
        RunStatus::Error => "ERROR",
    }
}

fn row_to_flow(r: sqlx::sqlite::SqliteRow) -> Result<StoredFlow> {
    let created: String = r.try_get("created_at")?;
    let updated: String = r.try_get("updated_at")?;
    Ok(StoredFlow {
        id: r.try_get("id")?,
        name: r.try_get("name")?,
        description: r.try_get("description")?,
        dsl_yaml: r.try_get("dsl_yaml")?,
        cron_expr: r.try_get("cron_expr")?,
        overlap_policy: r.try_get("overlap_policy")?,
        enabled: r.try_get::<i64, _>("enabled")? != 0,
        created_at: DateTime::parse_from_rfc3339(&created)?.with_timezone(&Utc),
        updated_at: DateTime::parse_from_rfc3339(&updated)?.with_timezone(&Utc),
    })
}

fn row_to_alert_channel(r: sqlx::sqlite::SqliteRow) -> Result<StoredAlertChannel> {
    let created: String = r.try_get("created_at")?;
    let cfg_raw: String = r.try_get("config_json")?;
    Ok(StoredAlertChannel {
        id: r.try_get("id")?,
        name: r.try_get("name")?,
        channel_type: r.try_get("channel_type")?,
        config_json: serde_json::from_str(&cfg_raw)?,
        enabled: r.try_get::<i64, _>("enabled")? != 0,
        created_at: DateTime::parse_from_rfc3339(&created)?.with_timezone(&Utc),
    })
}

fn percentile_ms(sorted: &[i64], pct: f64) -> i64 {
    let idx = ((pct * (sorted.len() as f64)).ceil() as usize)
        .saturating_sub(1)
        .min(sorted.len() - 1);
    sorted[idx]
}

#[cfg(test)]
mod tests {
    use super::*;
    use veriknot_core::parse_flow_yaml;

    #[tokio::test]
    async fn storage_crud_runs_and_pruning() {
        let storage = Storage::in_memory().await.unwrap();
        let yaml = r#"
schema_version: 1
id: api-ping
name: "API Ping"
schedule:
  cron: "*/1 * * * *"
nodes:
  - id: ping
    type: http_act
    config:
      method: GET
      url: "https://example.com"
edges: []
"#;
        let spec = parse_flow_yaml(yaml).unwrap();
        let saved = storage.upsert_flow(&spec, yaml, true).await.unwrap();
        assert_eq!(saved.id, "api-ping");
        assert_eq!(saved.cron_expr.as_deref(), Some("*/1 * * * *"));

        let now = Utc::now();
        let run = FlowRunResult {
            run_id: "run-1".into(),
            flow_id: "api-ping".into(),
            status: RunStatus::Passed,
            duration_ms: 42,
            started_at: now,
            finished_at: now,
            nodes: vec![],
            trace_id: None,
        };
        storage.save_run("cron", &run).await.unwrap();

        let runs = storage.list_runs("api-ping", 10).await.unwrap();
        assert_eq!(runs.len(), 1);
        assert_eq!(runs[0].status, "PASSED");

        let loaded = storage.get_run("run-1").await.unwrap().unwrap();
        assert_eq!(loaded.duration_ms, 42);

        let old_run = FlowRunResult {
            run_id: "run-old".into(),
            flow_id: "api-ping".into(),
            status: RunStatus::Failed,
            duration_ms: 100,
            started_at: now - Duration::days(40),
            finished_at: now - Duration::days(40),
            nodes: vec![],
            trace_id: None,
        };
        storage.save_run("cron", &old_run).await.unwrap();
        let pruned = storage.prune_old_runs(30).await.unwrap();
        assert_eq!(pruned, 1);
    }

    #[tokio::test]
    async fn prune_runs_respects_passed_and_failed_retention_and_runs_maintenance() {
        let storage = Storage::in_memory().await.unwrap();
        let yaml = r#"
schema_version: 1
id: retention-test
name: "Retention Test"
nodes:
  - id: a
    type: http_act
"#;
        let spec = parse_flow_yaml(yaml).unwrap();
        storage.upsert_flow(&spec, yaml, true).await.unwrap();

        let now = Utc::now();
        let make_run = |id: &str, status: RunStatus, age_days: i64| FlowRunResult {
            run_id: id.into(),
            flow_id: "retention-test".into(),
            status,
            duration_ms: 10,
            started_at: now - Duration::days(age_days),
            finished_at: now - Duration::days(age_days),
            nodes: vec![],
            trace_id: None,
        };

        // Passed: 3d (keep), 10d (prune with 7d)
        storage.save_run("cron", &make_run("pass-3d", RunStatus::Passed, 3)).await.unwrap();
        storage.save_run("cron", &make_run("pass-10d", RunStatus::Passed, 10)).await.unwrap();
        // Failed: 10d (keep with 30d), 35d (prune with 30d)
        storage.save_run("cron", &make_run("fail-10d", RunStatus::Failed, 10)).await.unwrap();
        storage.save_run("cron", &make_run("fail-35d", RunStatus::Failed, 35)).await.unwrap();

        let report = storage
            .prune_runs(RetentionPolicy {
                passed_days: 7,
                failed_days: 30,
            })
            .await
            .unwrap();

        assert_eq!(report.deleted_passed_runs, 1);
        assert_eq!(report.deleted_failed_runs, 1);

        let remaining = storage.list_runs("retention-test", 10).await.unwrap();
        let ids: Vec<&str> = remaining.iter().map(|r| r.id.as_str()).collect();
        assert!(ids.contains(&"pass-3d"));
        assert!(ids.contains(&"fail-10d"));
        assert!(!ids.contains(&"pass-10d"));
        assert!(!ids.contains(&"fail-35d"));
    }

    #[tokio::test]
    async fn vault_aes256_gcm_and_environments_crud() {
        let vault = SecretVault::from_passphrase("test-master-key-123");
        let mut secrets = HashMap::new();
        secrets.insert("API_KEY".into(), "sk_live_secret_999".into());

        let blob = vault.encrypt_map(&secrets).unwrap();
        assert!(blob.starts_with("v1:"));
        assert!(!blob.contains("sk_live_secret_999"));

        let decrypted = vault.decrypt_map(&blob).unwrap();
        assert_eq!(decrypted.get("API_KEY").unwrap(), "sk_live_secret_999");

        // Wrong key or tampered blob must fail
        let wrong_vault = SecretVault::from_passphrase("wrong-key");
        assert!(wrong_vault.decrypt_map(&blob).is_err());

        // Environments CRUD + secret merge
        let storage = Storage::in_memory().await.unwrap();
        let mut vars = HashMap::new();
        vars.insert("BASE_URL".into(), "https://api.example.com".into());
        let mut patch = HashMap::new();
        patch.insert("TOKEN".into(), Some("secret-token-1".into()));

        let env = storage
            .upsert_environment("prod", &vars, &patch, true)
            .await
            .unwrap();
        assert_eq!(env.secret_keys, vec!["TOKEN"]);
        assert!(env.is_default);

        // Patch adds second secret without wiping TOKEN
        let mut patch2 = HashMap::new();
        patch2.insert("DB_PASS".into(), Some("pg-secret".into()));
        let env2 = storage
            .upsert_environment("prod", &vars, &patch2, true)
            .await
            .unwrap();
        assert_eq!(env2.secret_keys, vec!["DB_PASS", "TOKEN"]);

        let (res_vars, res_secrets) = storage.resolve_default_environment().await.unwrap();
        assert_eq!(res_vars.get("BASE_URL").unwrap(), "https://api.example.com");
        assert_eq!(res_secrets.get("TOKEN").unwrap(), "secret-token-1");
        assert_eq!(res_secrets.get("DB_PASS").unwrap(), "pg-secret");
    }

    #[tokio::test]
    async fn storage_flow_metrics_uptime_and_percentiles() {
        let storage = Storage::in_memory().await.unwrap();
        let spec = FlowSpec {
            schema_version: 1,
            id: "metrics-flow".into(),
            name: "Metrics Flow".into(),
            description: None,
            schedule: None,
            retry_policy: None,
            nodes: vec![],
            edges: vec![],
        };
        storage
            .upsert_flow(
                &spec,
                "schema_version: 1\nid: metrics-flow\nname: Metrics Flow\nnodes: []\n",
                true,
            )
            .await
            .unwrap();

        let now = Utc::now();
        let samples = [
            (RunStatus::Passed, 100u64, 1i64),
            (RunStatus::Passed, 200u64, 2i64),
            (RunStatus::Failed, 500u64, 3i64),
            (RunStatus::Passed, 120u64, 4i64),
            // Outside 24h window -> excluded
            (RunStatus::Failed, 9000u64, 48i64),
        ];

        for (idx, (status, dur, hours_ago)) in samples.into_iter().enumerate() {
            let ts = now - Duration::hours(hours_ago);
            let run = FlowRunResult {
                run_id: format!("run-{idx}"),
                flow_id: "metrics-flow".into(),
                status,
                duration_ms: dur,
                started_at: ts,
                finished_at: ts,
                nodes: vec![],
                trace_id: None,
            };
            storage.save_run("cron", &run).await.unwrap();
        }

        let metrics = storage.get_flow_metrics("metrics-flow", 24).await.unwrap();
        assert_eq!(metrics.total_runs, 4);
        assert_eq!(metrics.passed_runs, 3);
        assert_eq!(metrics.failed_runs, 1);
        assert_eq!(metrics.uptime_pct, Some(75.0));
        assert_eq!(metrics.p50_ms, Some(120));
        assert_eq!(metrics.p95_ms, Some(500));
        assert_eq!(metrics.avg_ms, Some(230));

        let status = storage.get_public_status(24, 30).await.unwrap();
        assert_eq!(status.flows.len(), 1);
        assert_eq!(status.flows[0].current_status, "degraded");
        assert_eq!(status.overall_status, "degraded");
        assert_eq!(status.flows[0].recent_runs.len(), 5);
    }

    #[tokio::test]
    async fn storage_maintenance_windows_active_and_global() {
        let storage = Storage::in_memory().await.unwrap();
        let now = Utc::now();
        // Global active window
        storage
            .upsert_maintenance_window(
                "mw-global",
                "DB Upgrade",
                None,
                now - Duration::minutes(10),
                now + Duration::minutes(20),
                Some("Scheduled maintenance"),
                true,
            )
            .await
            .unwrap();
        let hit = storage
            .find_active_maintenance_window("any-flow", now)
            .await
            .unwrap();
        assert_eq!(hit.unwrap().id, "mw-global");

        // Disable global, add flow-specific active window
        storage.delete_maintenance_window("mw-global").await.unwrap();
        storage
            .upsert_maintenance_window(
                "mw-flow",
                "API Deploy",
                Some("checkout-flow"),
                now - Duration::minutes(5),
                now + Duration::minutes(10),
                None,
                true,
            )
            .await
            .unwrap();
        assert!(storage
            .find_active_maintenance_window("checkout-flow", now)
            .await
            .unwrap()
            .is_some());
        assert!(storage
            .find_active_maintenance_window("other-flow", now)
            .await
            .unwrap()
            .is_none());
    }

    #[tokio::test]
    async fn storage_versions_incidents_branding_and_audit_logs() {
        let storage = Storage::in_memory().await.unwrap();
        let yaml_v1 = r#"
schema_version: 1
id: ver-flow
name: "Versioned Flow"
nodes:
  - id: ping
    type: http_act
    config:
      method: GET
      url: "https://example.com/v1"
edges: []
"#;
        let yaml_v2 = yaml_v1.replace("/v1", "/v2");
        let spec1 = parse_flow_yaml(yaml_v1).unwrap();
        let spec2 = parse_flow_yaml(&yaml_v2).unwrap();

        storage.upsert_flow(&spec1, yaml_v1, true).await.unwrap();
        // Identical save should not create a duplicate version
        storage.upsert_flow(&spec1, yaml_v1, true).await.unwrap();
        // Modified save creates v2
        storage.upsert_flow(&spec2, &yaml_v2, true).await.unwrap();

        let versions = storage.list_flow_versions("ver-flow", 20).await.unwrap();
        assert_eq!(versions.len(), 2);
        assert_eq!(versions[0].version_number, 2);
        assert_eq!(versions[1].version_number, 1);

        // Restore v1 -> creates v3 with restore note
        let restored = storage
            .restore_flow_version("ver-flow", &versions[1].id)
            .await
            .unwrap()
            .unwrap();
        assert!(restored.dsl_yaml.contains("/v1"));
        let versions_after = storage.list_flow_versions("ver-flow", 20).await.unwrap();
        assert_eq!(versions_after.len(), 3);
        assert_eq!(
            versions_after[0].change_note.as_deref(),
            Some("Restored from v1")
        );

        // Incidents lifecycle
        let inc = storage
            .create_incident("ver-flow", "API degraded", "major", "502 from edge")
            .await
            .unwrap();
        assert_eq!(inc.status, "investigating");
        assert_eq!(inc.updates.len(), 1);
        assert!(storage
            .find_open_incident_for_flow("ver-flow")
            .await
            .unwrap()
            .is_some());

        let resolved = storage
            .add_incident_update(&inc.id, "resolved", "Upstream recovered")
            .await
            .unwrap()
            .unwrap();
        assert_eq!(resolved.status, "resolved");
        assert!(resolved.resolved_at.is_some());
        assert_eq!(resolved.updates.len(), 2);
        assert!(storage
            .find_open_incident_for_flow("ver-flow")
            .await
            .unwrap()
            .is_none());

        // Branding config
        let cfg = StatusPageConfig {
            title: "Acme Cloud Status".into(),
            description: "Production API & Edge".into(),
            logo_url: Some("https://example.com/logo.png".into()),
            show_incidents: true,
        };
        storage.save_status_page_config(&cfg).await.unwrap();
        let pub_status = storage.get_public_status(24, 30).await.unwrap();
        assert_eq!(pub_status.branding.title, "Acme Cloud Status");
        assert_eq!(pub_status.incidents.len(), 1);

        // Audit logs
        storage
            .record_audit_log(
                "flow.restore_version",
                "flow",
                "ver-flow",
                "admin",
                Some(serde_json::json!({ "version": 1 })),
            )
            .await
            .unwrap();
        let logs = storage.list_audit_logs(20, Some("flow")).await.unwrap();
        assert_eq!(logs.len(), 1);
        assert_eq!(logs[0].action, "flow.restore_version");
    }
}
