use anyhow::Result;
use chrono::Utc;
use std::fmt::Write as _;
use veriknot_storage::Storage;

/// Escape a Prometheus label value (`\`, `"`, and `\n`).
pub fn escape_label(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for ch in raw.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '\n' => out.push_str("\\n"),
            c => out.push(c),
        }
    }
    out
}

/// Render all flow health, uptime, and latency metrics in Prometheus Text Exposition Format.
pub async fn render_prometheus(storage: &Storage) -> Result<String> {
    let flows = storage.list_flows().await?;
    let now = Utc::now();
    let mut out = String::with_capacity(2048);

    writeln!(out, "# HELP veriknot_flows_total Total number of configured flows.")?;
    writeln!(out, "# TYPE veriknot_flows_total gauge")?;
    writeln!(out, "veriknot_flows_total {}", flows.len())?;

    writeln!(
        out,
        "# HELP veriknot_flow_enabled Whether scheduled execution is enabled for the flow (1=yes, 0=no)."
    )?;
    writeln!(out, "# TYPE veriknot_flow_enabled gauge")?;

    let mut maint_lines = String::new();
    let mut up_lines = String::new();
    let mut dur_lines = String::new();
    let mut uptime_lines = String::new();
    let mut runs_lines = String::new();
    let mut p50_lines = String::new();
    let mut p95_lines = String::new();

    for flow in &flows {
        let fid = escape_label(&flow.id);
        let fname = escape_label(&flow.name);
        let labels = format!("flow_id=\"{fid}\",flow_name=\"{fname}\"");

        writeln!(
            out,
            "veriknot_flow_enabled{{{labels}}} {}",
            if flow.enabled { 1 } else { 0 }
        )?;

        let in_maint = storage
            .find_active_maintenance_window(&flow.id, now)
            .await?
            .is_some();
        writeln!(
            maint_lines,
            "veriknot_flow_in_maintenance{{{labels}}} {}",
            if in_maint { 1 } else { 0 }
        )?;

        let recent = storage.list_runs(&flow.id, 1).await?;
        if let Some(last) = recent.first() {
            let up = if last.status.eq_ignore_ascii_case("PASSED") {
                1
            } else {
                0
            };
            writeln!(up_lines, "veriknot_flow_up{{{labels}}} {up}")?;
            writeln!(
                dur_lines,
                "veriknot_flow_last_duration_ms{{{labels}}} {}",
                last.duration_ms.max(0)
            )?;
        }

        let metrics = storage.get_flow_metrics(&flow.id, 24).await?;
        writeln!(
            runs_lines,
            "veriknot_flow_runs_24h{{{labels},status=\"passed\"}} {}",
            metrics.passed_runs
        )?;
        writeln!(
            runs_lines,
            "veriknot_flow_runs_24h{{{labels},status=\"failed\"}} {}",
            metrics.failed_runs
        )?;

        if let Some(uptime_pct) = metrics.uptime_pct {
            writeln!(
                uptime_lines,
                "veriknot_flow_uptime_ratio_24h{{{labels}}} {:.4}",
                uptime_pct / 100.0
            )?;
        }
        if let Some(p50) = metrics.p50_ms {
            writeln!(p50_lines, "veriknot_flow_latency_p50_ms_24h{{{labels}}} {p50}")?;
        }
        if let Some(p95) = metrics.p95_ms {
            writeln!(p95_lines, "veriknot_flow_latency_p95_ms_24h{{{labels}}} {p95}")?;
        }
    }

    writeln!(
        out,
        "# HELP veriknot_flow_in_maintenance Whether an active maintenance window covers the flow."
    )?;
    writeln!(out, "# TYPE veriknot_flow_in_maintenance gauge")?;
    out.push_str(&maint_lines);

    writeln!(
        out,
        "# HELP veriknot_flow_up Latest run status for each flow (1=passed, 0=failed/error)."
    )?;
    writeln!(out, "# TYPE veriknot_flow_up gauge")?;
    out.push_str(&up_lines);

    writeln!(
        out,
        "# HELP veriknot_flow_last_duration_ms Duration in milliseconds of the latest run."
    )?;
    writeln!(out, "# TYPE veriknot_flow_last_duration_ms gauge")?;
    out.push_str(&dur_lines);

    writeln!(
        out,
        "# HELP veriknot_flow_uptime_ratio_24h Pass ratio (0.0-1.0) over the last 24 hours."
    )?;
    writeln!(out, "# TYPE veriknot_flow_uptime_ratio_24h gauge")?;
    out.push_str(&uptime_lines);

    writeln!(
        out,
        "# HELP veriknot_flow_runs_24h Number of runs over the last 24 hours by status."
    )?;
    writeln!(out, "# TYPE veriknot_flow_runs_24h gauge")?;
    out.push_str(&runs_lines);

    writeln!(
        out,
        "# HELP veriknot_flow_latency_p50_ms_24h 50th percentile run latency (ms) over 24h."
    )?;
    writeln!(out, "# TYPE veriknot_flow_latency_p50_ms_24h gauge")?;
    out.push_str(&p50_lines);

    writeln!(
        out,
        "# HELP veriknot_flow_latency_p95_ms_24h 95th percentile run latency (ms) over 24h."
    )?;
    writeln!(out, "# TYPE veriknot_flow_latency_p95_ms_24h gauge")?;
    out.push_str(&p95_lines);

    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;
    use veriknot_core::{FlowRunResult, FlowSpec, RunStatus};

    #[test]
    fn prometheus_escape_handles_quotes_backslashes_and_newlines() {
        assert_eq!(escape_label("a\"b\\c\nd"), "a\\\"b\\\\c\\nd");
    }

    #[tokio::test]
    async fn prometheus_render_outputs_expected_series() {
        let storage = Storage::in_memory().await.unwrap();
        let spec = FlowSpec {
            schema_version: 1,
            id: "api-health".into(),
            name: "API \"Health\"".into(),
            description: None,
            schedule: None,
            retry_policy: None,
            nodes: vec![],
            edges: vec![],
        };
        storage
            .upsert_flow(&spec, "schema_version: 1\nid: api-health\nname: API\nnodes: []\n", true)
            .await
            .unwrap();

        let now = Utc::now();
        let run = FlowRunResult {
            run_id: "r1".into(),
            flow_id: "api-health".into(),
            status: RunStatus::Passed,
            duration_ms: 84,
            started_at: now,
            finished_at: now,
            nodes: vec![],
            trace_id: None,
        };
        storage.save_run("cron", &run).await.unwrap();

        let text = render_prometheus(&storage).await.unwrap();
        assert!(text.contains("veriknot_flows_total 1"));
        assert!(text.contains("veriknot_flow_up{flow_id=\"api-health\",flow_name=\"API \\\"Health\\\"\"} 1"));
        assert!(text.contains("veriknot_flow_last_duration_ms{flow_id=\"api-health\",flow_name=\"API \\\"Health\\\"\"} 84"));
        assert!(text.contains("veriknot_flow_uptime_ratio_24h{flow_id=\"api-health\",flow_name=\"API \\\"Health\\\"\"} 1.0000"));
        let _ = HashMap::<String, String>::new();
    }
}
