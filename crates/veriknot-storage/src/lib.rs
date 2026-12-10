pub mod schema;

use anyhow::{Context, Result};
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions};
use sqlx::{Row, SqlitePool};
use std::str::FromStr;
use veriknot_core::{FlowRunResult, FlowSpec, RunStatus};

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

/// SQLite (WAL) persistence layer for flows, runs, and alerting state.
#[derive(Clone)]
pub struct Storage {
    pool: SqlitePool,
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
        Ok(Self { pool })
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

        self.get_flow(&spec.id)
            .await?
            .context("flow must exist immediately after upsert")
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

    /// Delete run records older than `retention_days` (default 30 days in production).
    pub async fn prune_old_runs(&self, retention_days: i64) -> Result<u64> {
        let cutoff = (Utc::now() - Duration::days(retention_days)).to_rfc3339();
        let res = sqlx::query("DELETE FROM flow_runs WHERE started_at < ?1")
            .bind(cutoff)
            .execute(&self.pool)
            .await?;
        Ok(res.rows_affected())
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
        };
        storage.save_run("cron", &old_run).await.unwrap();
        let pruned = storage.prune_old_runs(30).await.unwrap();
        assert_eq!(pruned, 1);
    }
}
