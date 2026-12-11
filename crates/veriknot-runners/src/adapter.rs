use crate::NodeRunner;
use anyhow::{anyhow, Result};
use async_trait::async_trait;
use quick_xml::events::Event;
use quick_xml::Reader;
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use tokio::process::Command;
use uuid::Uuid;
use veriknot_core::{AssertionOutcome, ExecutionContext, NodeOutput, NodeSpec};

const MAX_STREAM_BYTES: usize = 256 * 1024;
const DEFAULT_ADAPTER_TIMEOUT_MS: u64 = 60_000;

#[derive(Debug, Deserialize)]
struct AdapterConfig {
    #[serde(default = "default_framework")]
    framework: String,
    #[serde(default)]
    command: Option<String>,
    #[serde(default)]
    args: Vec<String>,
    #[serde(default)]
    cwd: Option<String>,
    #[serde(default)]
    report_path: Option<String>,
    #[serde(default)]
    env: HashMap<String, String>,
    #[serde(default = "default_adapter_timeout")]
    timeout_ms: u64,
}

fn default_framework() -> String {
    "junit".to_string()
}

fn default_adapter_timeout() -> u64 {
    DEFAULT_ADAPTER_TIMEOUT_MS
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AdapterTestCase {
    pub name: String,
    pub status: String,
    pub duration_ms: Option<u64>,
    pub detail: Option<String>,
}

/// Executes external test suites (Pytest, Jest, Vitest, Pest, Go test, JUnit) for `adapter_act` nodes.
pub struct AdapterActRunner;

impl Default for AdapterActRunner {
    fn default() -> Self {
        Self
    }
}

impl AdapterActRunner {
    pub fn new() -> Self {
        Self
    }

    pub async fn execute_adapter(
        &self,
        node: &NodeSpec,
        ctx: &ExecutionContext,
    ) -> Result<(NodeOutput, Vec<AssertionOutcome>)> {
        let cfg: AdapterConfig = serde_json::from_value(node.config.clone())
            .map_err(|e| anyhow!("Invalid adapter_act config in node '{}': {e}", node.id))?;

        let framework = cfg.framework.trim().to_ascii_lowercase();
        let cwd_str = cfg.cwd.as_deref().map(|c| ctx.interpolate_str(c));

        let uses_junit_file = matches!(framework.as_str(), "pytest" | "pest" | "junit");
        let (report_path, cleanup_report) = if uses_junit_file {
            match cfg.report_path.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                Some(raw) => {
                    let p = PathBuf::from(ctx.interpolate_str(raw));
                    let resolved = if p.is_relative() {
                        if let Some(ref cwd) = cwd_str {
                            Path::new(cwd).join(p)
                        } else {
                            p
                        }
                    } else {
                        p
                    };
                    (Some(resolved), false)
                }
                None => {
                    let tmp = std::env::temp_dir()
                        .join(format!("veriknot-junit-{}.xml", Uuid::new_v4()));
                    (Some(tmp), true)
                }
            }
        } else {
            (None, false)
        };

        let report_path_str = report_path
            .as_ref()
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_default();

        let rendered_user_args: Vec<String> = cfg
            .args
            .iter()
            .map(|a| {
                let interpolated = ctx.interpolate_str(a);
                if report_path_str.is_empty() {
                    interpolated
                } else {
                    interpolated.replace("{{report_path}}", &report_path_str)
                }
            })
            .collect();

        let (program, full_args): (String, Vec<String>) = match cfg
            .command
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            Some(cmd_override) => (ctx.interpolate_str(cmd_override), rendered_user_args),
            None => match framework.as_str() {
                "pytest" => {
                    let mut a = vec![format!("--junitxml={report_path_str}")];
                    a.extend(rendered_user_args);
                    ("pytest".to_string(), a)
                }
                "jest" => {
                    let mut a = vec!["jest".to_string(), "--json".to_string()];
                    a.extend(rendered_user_args);
                    ("npx".to_string(), a)
                }
                "vitest" => {
                    let mut a = vec![
                        "vitest".to_string(),
                        "run".to_string(),
                        "--reporter=json".to_string(),
                    ];
                    a.extend(rendered_user_args);
                    ("npx".to_string(), a)
                }
                "pest" => {
                    let mut a = vec!["--log-junit".to_string(), report_path_str.clone()];
                    a.extend(rendered_user_args);
                    ("./vendor/bin/pest".to_string(), a)
                }
                "go_test" => {
                    let mut a = vec!["test".to_string(), "-json".to_string()];
                    if rendered_user_args.is_empty() {
                        a.push("./...".to_string());
                    } else {
                        a.extend(rendered_user_args);
                    }
                    ("go".to_string(), a)
                }
                "junit" => {
                    anyhow::bail!(
                        "adapter_act node '{}' with framework 'junit' requires 'command'",
                        node.id
                    );
                }
                other => {
                    anyhow::bail!(
                        "Unsupported adapter framework '{other}' in node '{}' (expected pytest, jest, vitest, pest, go_test, or junit)",
                        node.id
                    );
                }
            },
        };

        let mut cmd = Command::new(&program);
        cmd.args(&full_args);
        if let Some(ref dir) = cwd_str {
            cmd.current_dir(dir);
        }
        for (k, v) in &cfg.env {
            cmd.env(k, ctx.interpolate_str(v));
        }
        cmd.kill_on_drop(true);

        let start = Instant::now();
        let timeout_dur = Duration::from_millis(cfg.timeout_ms.max(100));
        let output = tokio::time::timeout(timeout_dur, cmd.output())
            .await
            .map_err(|_| {
                if cleanup_report {
                    if let Some(ref p) = report_path {
                        let _ = std::fs::remove_file(p);
                    }
                }
                anyhow!("Adapter command timed out after {} ms", cfg.timeout_ms)
            })?
            .map_err(|e| {
                if cleanup_report {
                    if let Some(ref p) = report_path {
                        let _ = std::fs::remove_file(p);
                    }
                }
                anyhow!("Failed to spawn adapter command '{program}': {e}")
            })?;

        let latency_ms = start.elapsed().as_millis() as u64;
        let exit_code = output.status.code();
        let (stdout, trunc_out) = truncate_bytes(&output.stdout, MAX_STREAM_BYTES);
        let (stderr, trunc_err) = truncate_bytes(&output.stderr, MAX_STREAM_BYTES);

        let junit_xml_raw = if let Some(ref path) = report_path {
            let content = std::fs::read_to_string(path).ok();
            if cleanup_report {
                let _ = std::fs::remove_file(path);
            }
            content
        } else {
            None
        };

        let cases = match framework.as_str() {
            "pytest" | "pest" | "junit" => {
                let xml_src = junit_xml_raw
                    .as_deref()
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or(&stdout);
                if xml_src.trim().is_empty() {
                    Vec::new()
                } else {
                    parse_junit_xml(xml_src).unwrap_or_default()
                }
            }
            "jest" | "vitest" => parse_jest_json(&stdout).unwrap_or_default(),
            "go_test" => parse_go_test_json(&stdout),
            _ => Vec::new(),
        };

        let total = cases.len();
        let passed_cnt = cases.iter().filter(|c| c.status == "passed").count();
        let failed_cnt = cases.iter().filter(|c| c.status == "failed").count();
        let skipped_cnt = cases.iter().filter(|c| c.status == "skipped").count();

        let mut outcomes: Vec<AssertionOutcome> = cases
            .iter()
            .map(|c| {
                let is_ok = c.status != "failed";
                let actual_val = c.detail.as_deref().unwrap_or(&c.status);
                let message = match (&c.status[..], &c.detail) {
                    ("passed", _) => format!("{} passed", c.name),
                    ("skipped", _) => format!("{} skipped", c.name),
                    (_, Some(det)) if !det.is_empty() => format!("{} failed: {}", c.name, det),
                    _ => format!("{} failed", c.name),
                };
                AssertionOutcome {
                    rule_id: Some(c.name.clone()),
                    assertion_type: format!("adapter:{framework}"),
                    target: c.name.clone(),
                    passed: is_ok,
                    expected: "passed".to_string(),
                    actual: actual_val.to_string(),
                    message,
                }
            })
            .collect();

        if outcomes.is_empty() && exit_code != Some(0) {
            let snippet_src = if stderr.trim().is_empty() {
                stdout.trim()
            } else {
                stderr.trim()
            };
            let snippet: String = snippet_src.chars().take(240).collect();
            outcomes.push(AssertionOutcome {
                rule_id: None,
                assertion_type: format!("adapter:{framework}"),
                target: "exit_code".to_string(),
                passed: false,
                expected: "0".to_string(),
                actual: exit_code
                    .map(|c| c.to_string())
                    .unwrap_or_else(|| "none".to_string()),
                message: if snippet.is_empty() {
                    format!("Adapter '{framework}' exited with code {exit_code:?}")
                } else {
                    format!("Adapter '{framework}' exited with code {exit_code:?}: {snippet}")
                },
            });
        }

        let node_output = NodeOutput {
            status_code: None,
            exit_code,
            stdout: Some(stdout.clone()),
            stderr: Some(stderr),
            latency_ms,
            headers: HashMap::new(),
            body: stdout,
            body_json: None,
            truncated: trunc_out || trunc_err,
            request_url: Some(format!("{program} {}", full_args.join(" "))),
            request_method: Some(framework.clone()),
            request_headers: HashMap::new(),
            extra: json!({
                "framework": framework,
                "total": total,
                "passed": passed_cnt,
                "failed": failed_cnt,
                "skipped": skipped_cnt,
            }),
            ..Default::default()
        };

        Ok((node_output, outcomes))
    }
}

#[async_trait]
impl NodeRunner for AdapterActRunner {
    fn node_type(&self) -> &'static str {
        "adapter_act"
    }

    async fn execute(&self, node: &NodeSpec, ctx: &ExecutionContext) -> Result<NodeOutput> {
        let (output, _) = self.execute_adapter(node, ctx).await?;
        Ok(output)
    }
}

fn truncate_bytes(bytes: &[u8], limit: usize) -> (String, bool) {
    if bytes.len() > limit {
        (
            String::from_utf8_lossy(&bytes[..limit]).into_owned(),
            true,
        )
    } else {
        (String::from_utf8_lossy(bytes).into_owned(), false)
    }
}

pub fn parse_junit_xml(xml: &str) -> Result<Vec<AdapterTestCase>> {
    let mut reader = Reader::from_str(xml);
    reader.config_mut().trim_text(true);
    let mut buf = Vec::new();
    let mut cases = Vec::new();

    let mut current_case: Option<AdapterTestCase> = None;
    let mut in_failure_or_error = false;
    let mut detail_buf = String::new();

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(ref e)) => match e.name().as_ref() {
                b"testcase" => {
                    current_case = Some(extract_testcase_attrs(e));
                }
                b"failure" | b"error" if current_case.is_some() => {
                    in_failure_or_error = true;
                    detail_buf.clear();
                    if let Some(ref mut c) = current_case {
                        c.status = "failed".to_string();
                        if let Some(msg) = extract_attr(e, "message") {
                            detail_buf.push_str(&msg);
                        }
                    }
                }
                b"skipped" if current_case.is_some() => {
                    if let Some(ref mut c) = current_case {
                        if c.status == "passed" {
                            c.status = "skipped".to_string();
                        }
                        if let Some(msg) = extract_attr(e, "message") {
                            c.detail = Some(msg);
                        }
                    }
                }
                _ => {}
            },
            Ok(Event::Empty(ref e)) => match e.name().as_ref() {
                b"testcase" => {
                    cases.push(extract_testcase_attrs(e));
                }
                b"failure" | b"error" if current_case.is_some() => {
                    if let Some(ref mut c) = current_case {
                        c.status = "failed".to_string();
                        c.detail = extract_attr(e, "message");
                    }
                }
                b"skipped" if current_case.is_some() => {
                    if let Some(ref mut c) = current_case {
                        if c.status == "passed" {
                            c.status = "skipped".to_string();
                        }
                        c.detail = extract_attr(e, "message");
                    }
                }
                _ => {}
            },
            Ok(Event::Text(ref e)) if in_failure_or_error => {
                if let Ok(txt) = e.unescape() {
                    let trimmed = txt.trim();
                    if !trimmed.is_empty() {
                        if !detail_buf.is_empty() {
                            detail_buf.push_str(" — ");
                        }
                        detail_buf.push_str(trimmed);
                    }
                }
            }
            Ok(Event::CData(ref e)) if in_failure_or_error => {
                let txt = String::from_utf8_lossy(e.as_ref());
                let trimmed = txt.trim();
                if !trimmed.is_empty() {
                    if !detail_buf.is_empty() {
                        detail_buf.push_str(" — ");
                    }
                    detail_buf.push_str(trimmed);
                }
            }
            Ok(Event::End(ref e)) => match e.name().as_ref() {
                b"failure" | b"error" if in_failure_or_error => {
                    in_failure_or_error = false;
                    if let Some(ref mut c) = current_case {
                        if !detail_buf.is_empty() {
                            c.detail = Some(detail_buf.chars().take(400).collect());
                        }
                    }
                    detail_buf.clear();
                }
                b"testcase" => {
                    if let Some(c) = current_case.take() {
                        cases.push(c);
                    }
                }
                _ => {}
            },
            Ok(Event::Eof) => break,
            Err(e) => return Err(anyhow!("Failed to parse JUnit XML: {e}")),
            _ => {}
        }
        buf.clear();
    }

    Ok(cases)
}

fn extract_testcase_attrs(e: &quick_xml::events::BytesStart<'_>) -> AdapterTestCase {
    let classname = extract_attr(e, "classname").unwrap_or_default();
    let name = extract_attr(e, "name").unwrap_or_else(|| "unnamed".to_string());
    let full_name = if classname.is_empty() {
        name
    } else {
        format!("{classname}::{name}")
    };
    let duration_ms = extract_attr(e, "time")
        .and_then(|t| t.parse::<f64>().ok())
        .map(|secs| (secs * 1000.0).round().max(0.0) as u64);

    AdapterTestCase {
        name: full_name,
        status: "passed".to_string(),
        duration_ms,
        detail: None,
    }
}

fn extract_attr(e: &quick_xml::events::BytesStart<'_>, target: &str) -> Option<String> {
    for attr in e.attributes().flatten() {
        if attr.key.as_ref() == target.as_bytes() {
            if let Ok(val) = attr.unescape_value() {
                return Some(val.into_owned());
            }
        }
    }
    None
}

pub fn parse_jest_json(stdout: &str) -> Result<Vec<AdapterTestCase>> {
    let parsed: Value = serde_json::from_str(stdout.trim()).or_else(|_| {
        let start = stdout
            .find('{')
            .ok_or_else(|| anyhow!("No JSON object in Jest/Vitest output"))?;
        let end = stdout
            .rfind('}')
            .ok_or_else(|| anyhow!("Unterminated JSON object in Jest/Vitest output"))?;
        if end < start {
            anyhow::bail!("Malformed JSON bounds in Jest/Vitest output");
        }
        serde_json::from_str::<Value>(&stdout[start..=end])
            .map_err(|e| anyhow!("Failed to parse Jest/Vitest JSON: {e}"))
    })?;

    let mut cases = Vec::new();
    let Some(test_results) = parsed.get("testResults").and_then(|v| v.as_array()) else {
        return Ok(cases);
    };

    for suite in test_results {
        if let Some(assertions) = suite.get("assertionResults").and_then(|v| v.as_array()) {
            for a in assertions {
                let name = a
                    .get("fullName")
                    .or_else(|| a.get("title"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("unnamed")
                    .to_string();
                let raw_status = a.get("status").and_then(|v| v.as_str()).unwrap_or("failed");
                let status = match raw_status {
                    "passed" => "passed",
                    "pending" | "skipped" | "todo" => "skipped",
                    _ => "failed",
                }
                .to_string();
                let duration_ms = a.get("duration").and_then(|v| v.as_u64());
                let detail = a
                    .get("failureMessages")
                    .and_then(|v| v.as_array())
                    .and_then(|arr| arr.first())
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim().chars().take(400).collect::<String>());
                cases.push(AdapterTestCase {
                    name,
                    status,
                    duration_ms,
                    detail,
                });
            }
        }
    }

    Ok(cases)
}

#[derive(Debug, Deserialize)]
struct GoTestEvent {
    #[serde(rename = "Action")]
    action: String,
    #[serde(rename = "Package", default)]
    package: String,
    #[serde(rename = "Test", default)]
    test: String,
    #[serde(rename = "Output", default)]
    output: String,
    #[serde(rename = "Elapsed")]
    elapsed: Option<f64>,
}

pub fn parse_go_test_json(stdout: &str) -> Vec<AdapterTestCase> {
    let mut outputs: HashMap<(String, String), String> = HashMap::new();
    let mut cases = Vec::new();

    for line in stdout.lines() {
        let trimmed = line.trim();
        if !trimmed.starts_with('{') {
            continue;
        }
        let Ok(ev) = serde_json::from_str::<GoTestEvent>(trimmed) else {
            continue;
        };
        if ev.test.is_empty() {
            continue;
        }
        let key = (ev.package.clone(), ev.test.clone());
        match ev.action.as_str() {
            "output" => {
                let entry = outputs.entry(key).or_default();
                if entry.len() < 1024 {
                    entry.push_str(&ev.output);
                }
            }
            "pass" | "fail" | "skip" => {
                let status = match ev.action.as_str() {
                    "pass" => "passed",
                    "skip" => "skipped",
                    _ => "failed",
                }
                .to_string();
                let duration_ms = ev
                    .elapsed
                    .map(|secs| (secs * 1000.0).round().max(0.0) as u64);
                let buffered = outputs.remove(&key);
                let detail = if status == "failed" {
                    buffered.map(|s| s.trim().chars().take(400).collect::<String>())
                } else {
                    None
                };
                let full_name = if ev.package.is_empty() {
                    ev.test
                } else {
                    format!("{}::{}", ev.package, ev.test)
                };
                cases.push(AdapterTestCase {
                    name: full_name,
                    status,
                    duration_ms,
                    detail,
                });
            }
            _ => {}
        }
    }

    cases
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_junit_xml_extracts_pass_fail_and_skipped() {
        let xml = r#"<?xml version="1.0" encoding="utf-8"?>
<testsuite name="pytest" tests="3" failures="1" skipped="1">
  <testcase classname="tests.test_api" name="test_health" time="0.042"/>
  <testcase classname="tests.test_api" name="test_login" time="0.120">
    <failure message="AssertionError: expected 200 got 500">stacktrace line</failure>
  </testcase>
  <testcase classname="tests.test_api" name="test_legacy" time="0.000">
    <skipped message="deprecated endpoint"/>
  </testcase>
</testsuite>"#;

        let cases = parse_junit_xml(xml).unwrap();
        assert_eq!(cases.len(), 3);
        assert_eq!(cases[0].name, "tests.test_api::test_health");
        assert_eq!(cases[0].status, "passed");
        assert_eq!(cases[0].duration_ms, Some(42));

        assert_eq!(cases[1].name, "tests.test_api::test_login");
        assert_eq!(cases[1].status, "failed");
        assert!(cases[1]
            .detail
            .as_deref()
            .unwrap()
            .contains("AssertionError: expected 200 got 500"));

        assert_eq!(cases[2].name, "tests.test_api::test_legacy");
        assert_eq!(cases[2].status, "skipped");
    }

    #[test]
    fn parse_jest_vitest_json_extracts_cases() {
        let raw = r#"
> test
{"numTotalTestSuites":1,"testResults":[{"assertionResults":[
  {"fullName":"auth login works","status":"passed","duration":18,"failureMessages":[]},
  {"fullName":"auth rejects bad token","status":"failed","duration":9,"failureMessages":["Expected 401 received 200"]},
  {"fullName":"auth oauth pending","status":"pending","duration":0,"failureMessages":[]}
]}]}
"#;
        let cases = parse_jest_json(raw).unwrap();
        assert_eq!(cases.len(), 3);
        assert_eq!(cases[0].status, "passed");
        assert_eq!(cases[1].status, "failed");
        assert_eq!(
            cases[1].detail.as_deref(),
            Some("Expected 401 received 200")
        );
        assert_eq!(cases[2].status, "skipped");
    }

    #[test]
    fn parse_go_test_ndjson_extracts_cases_and_failure_output() {
        let ndjson = r#"
{"Time":"2026-12-11T01:00:00Z","Action":"run","Package":"example.com/api","Test":"TestHealth"}
{"Time":"2026-12-11T01:00:00Z","Action":"pass","Package":"example.com/api","Test":"TestHealth","Elapsed":0.015}
{"Time":"2026-12-11T01:00:00Z","Action":"run","Package":"example.com/api","Test":"TestCheckout"}
{"Time":"2026-12-11T01:00:00Z","Action":"output","Package":"example.com/api","Test":"TestCheckout","Output":"    checkout_test.go:42: expected 200, got 503\n"}
{"Time":"2026-12-11T01:00:00Z","Action":"fail","Package":"example.com/api","Test":"TestCheckout","Elapsed":0.031}
{"Time":"2026-12-11T01:00:00Z","Action":"skip","Package":"example.com/api","Test":"TestOptional","Elapsed":0.0}
"#;
        let cases = parse_go_test_json(ndjson);
        assert_eq!(cases.len(), 3);
        assert_eq!(cases[0].name, "example.com/api::TestHealth");
        assert_eq!(cases[0].status, "passed");
        assert_eq!(cases[0].duration_ms, Some(15));

        assert_eq!(cases[1].name, "example.com/api::TestCheckout");
        assert_eq!(cases[1].status, "failed");
        assert!(cases[1]
            .detail
            .as_deref()
            .unwrap()
            .contains("expected 200, got 503"));

        assert_eq!(cases[2].status, "skipped");
    }
}
