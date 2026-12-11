use crate::NodeRunner;
use anyhow::{anyhow, Result};
use async_trait::async_trait;
use futures_util::{SinkExt, StreamExt};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::PathBuf;
use std::process::Stdio;
use std::time::{Duration, Instant};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::net::TcpStream;
use tokio::process::{Child, Command};
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream};
use uuid::Uuid;
use veriknot_core::{AssertionOutcome, ExecutionContext, NodeOutput, NodeSpec};

const MAX_BODY_BYTES: usize = 256 * 1024;
const MAX_SCREENSHOT_B64_BYTES: usize = 512 * 1024;
const DEFAULT_BROWSER_TIMEOUT_MS: u64 = 30_000;

#[derive(Debug, Deserialize)]
struct ViewportConfig {
    #[serde(default = "default_vp_width")]
    width: u32,
    #[serde(default = "default_vp_height")]
    height: u32,
}

impl Default for ViewportConfig {
    fn default() -> Self {
        Self {
            width: default_vp_width(),
            height: default_vp_height(),
        }
    }
}

fn default_vp_width() -> u32 {
    1280
}

fn default_vp_height() -> u32 {
    800
}

#[derive(Debug, Deserialize)]
struct BrowserStep {
    action: String,
    #[serde(default)]
    url: Option<String>,
    #[serde(default)]
    selector: Option<String>,
    #[serde(default)]
    value: Option<String>,
    #[serde(default)]
    contains: Option<String>,
    #[serde(default)]
    exact: Option<String>,
    #[serde(default)]
    script: Option<String>,
    #[serde(default)]
    timeout_ms: Option<u64>,
}

#[derive(Debug, Deserialize)]
struct BrowserConfig {
    #[serde(default)]
    url: Option<String>,
    #[serde(default)]
    cdp_url: Option<String>,
    #[serde(default)]
    viewport: ViewportConfig,
    #[serde(default)]
    steps: Vec<BrowserStep>,
    #[serde(default = "default_screenshot_mode")]
    screenshot: String,
    #[serde(default = "default_browser_timeout")]
    timeout_ms: u64,
}

fn default_screenshot_mode() -> String {
    "on_failure".to_string()
}

fn default_browser_timeout() -> u64 {
    DEFAULT_BROWSER_TIMEOUT_MS
}

struct LocalBrowserGuard {
    child: Child,
    user_data_dir: PathBuf,
}

impl Drop for LocalBrowserGuard {
    fn drop(&mut self) {
        let _ = self.child.start_kill();
        let _ = std::fs::remove_dir_all(&self.user_data_dir);
    }
}

struct CdpClient {
    ws: WebSocketStream<MaybeTlsStream<TcpStream>>,
    next_id: u64,
    console_errors: Vec<String>,
    failed_requests: Vec<String>,
}

impl CdpClient {
    async fn connect(ws_url: &str) -> Result<Self> {
        let (ws, _) = tokio_tungstenite::connect_async(ws_url)
            .await
            .map_err(|e| anyhow!("Failed to connect to CDP endpoint '{ws_url}': {e}"))?;
        Ok(Self {
            ws,
            next_id: 1,
            console_errors: Vec::new(),
            failed_requests: Vec::new(),
        })
    }

    fn record_event(&mut self, val: &Value) {
        let Some(method) = val.get("method").and_then(|m| m.as_str()) else {
            return;
        };
        let params = val.get("params");
        match method {
            "Runtime.exceptionThrown" if self.console_errors.len() < 50 => {
                let desc = params
                    .and_then(|p| p.get("exceptionDetails"))
                    .and_then(|ed| {
                        ed.get("exception")
                            .and_then(|e| e.get("description"))
                            .and_then(|d| d.as_str())
                            .or_else(|| ed.get("text").and_then(|t| t.as_str()))
                    })
                    .unwrap_or("Uncaught JS exception");
                self.console_errors.push(desc.chars().take(400).collect());
            }
            "Runtime.consoleAPICalled" if self.console_errors.len() < 50 => {
                let kind = params
                    .and_then(|p| p.get("type"))
                    .and_then(|t| t.as_str())
                    .unwrap_or("");
                if kind == "error" || kind == "assert" {
                    let msg = params
                        .and_then(|p| p.get("args"))
                        .and_then(|a| a.as_array())
                        .map(|args| {
                            args.iter()
                                .filter_map(|arg| {
                                    arg.get("value")
                                        .and_then(|v| v.as_str())
                                        .map(String::from)
                                        .or_else(|| {
                                            arg.get("description")
                                                .and_then(|d| d.as_str())
                                                .map(String::from)
                                        })
                                        .or_else(|| arg.get("value").map(|v| v.to_string()))
                                })
                                .collect::<Vec<_>>()
                                .join(" ")
                        })
                        .unwrap_or_default();
                    let formatted = if msg.is_empty() {
                        format!("console.{kind}()")
                    } else {
                        msg
                    };
                    self.console_errors
                        .push(formatted.chars().take(400).collect());
                }
            }
            "Network.responseReceived" if self.failed_requests.len() < 50 => {
                if let Some(resp) = params.and_then(|p| p.get("response")) {
                    let status = resp.get("status").and_then(|s| s.as_u64()).unwrap_or(0);
                    if status >= 400 {
                        let url = resp.get("url").and_then(|u| u.as_str()).unwrap_or("");
                        self.failed_requests
                            .push(format!("{status} {}", url.chars().take(300).collect::<String>()));
                    }
                }
            }
            "Network.loadingFailed" if self.failed_requests.len() < 50 => {
                if let Some(err_txt) = params.and_then(|p| p.get("errorText")).and_then(|e| e.as_str()) {
                    if !err_txt.is_empty() {
                        self.failed_requests
                            .push(format!("Network failed: {}", err_txt.chars().take(300).collect::<String>()));
                    }
                }
            }
            _ => {}
        }
    }

    async fn call(&mut self, method: &str, params: Value) -> Result<Value> {
        let id = self.next_id;
        self.next_id += 1;
        let payload = json!({
            "id": id,
            "method": method,
            "params": params,
        });
        self.ws
            .send(Message::Text(payload.to_string().into()))
            .await
            .map_err(|e| anyhow!("CDP send error ({method}): {e}"))?;

        while let Some(frame) = self.ws.next().await {
            match frame {
                Ok(Message::Text(txt)) => {
                    let Ok(val) = serde_json::from_str::<Value>(txt.as_ref()) else {
                        continue;
                    };
                    if val.get("id").and_then(|v| v.as_u64()) != Some(id) {
                        self.record_event(&val);
                        continue;
                    }
                    if let Some(err) = val.get("error") {
                        let msg = err
                            .get("message")
                            .and_then(|m| m.as_str())
                            .unwrap_or("Unknown CDP error");
                        anyhow::bail!("CDP {method} failed: {msg}");
                    }
                    return Ok(val.get("result").cloned().unwrap_or(Value::Null));
                }
                Ok(Message::Ping(p)) => {
                    let _ = self.ws.send(Message::Pong(p)).await;
                }
                Ok(Message::Close(_)) | Err(_) => {
                    anyhow::bail!("CDP connection closed while waiting for {method}");
                }
                _ => {}
            }
        }
        anyhow::bail!("CDP stream ended before {method} completed")
    }

    async fn eval(&mut self, expression: &str) -> Result<Value> {
        let res = self
            .call(
                "Runtime.evaluate",
                json!({
                    "expression": expression,
                    "returnByValue": true,
                    "awaitPromise": true
                }),
            )
            .await?;
        if let Some(exc) = res.get("exceptionDetails") {
            let desc = exc
                .get("exception")
                .and_then(|e| e.get("description"))
                .and_then(|d| d.as_str())
                .or_else(|| exc.get("text").and_then(|t| t.as_str()))
                .unwrap_or("JS evaluation exception");
            anyhow::bail!("Browser JS error: {desc}");
        }
        Ok(res
            .get("result")
            .and_then(|r| r.get("value"))
            .cloned()
            .unwrap_or(Value::Null))
    }

    async fn close(&mut self) {
        let _ = self.ws.send(Message::Close(None)).await;
    }
}

/// Executes Headless Browser E2E checks via Chrome DevTools Protocol (CDP) for `browser_act` nodes.
pub struct BrowserActRunner {
    http: reqwest::Client,
}

impl Default for BrowserActRunner {
    fn default() -> Self {
        Self::new()
    }
}

impl BrowserActRunner {
    pub fn new() -> Self {
        Self {
            http: reqwest::Client::builder()
                .timeout(Duration::from_secs(5))
                .build()
                .expect("reqwest client"),
        }
    }

    pub async fn execute_browser(
        &self,
        node: &NodeSpec,
        ctx: &ExecutionContext,
        allow_local_launch: bool,
    ) -> Result<(NodeOutput, Vec<AssertionOutcome>)> {
        let cfg: BrowserConfig = serde_json::from_value(node.config.clone())
            .map_err(|e| anyhow!("Invalid browser_act config in node '{}': {e}", node.id))?;

        let cdp_override = cfg
            .cdp_url
            .as_deref()
            .map(|s| ctx.interpolate_str(s))
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let timeout_dur = Duration::from_millis(cfg.timeout_ms.max(500));
        let start = Instant::now();

        let (ws_url, _guard) = match cdp_override {
            Some(ref raw) => (self.resolve_remote_cdp_ws(raw).await?, None),
            None => {
                if !allow_local_launch {
                    anyhow::bail!(
                        "Local headless browser launch is disabled by server policy (--disable-cli-runner); configure cdp_url to connect remotely"
                    );
                }
                let (ws, guard) = self.launch_local_chrome().await?;
                (ws, Some(guard))
            }
        };

        let result = tokio::time::timeout(timeout_dur, async {
            let mut cdp = CdpClient::connect(&ws_url).await?;
            let _ = cdp.call("Page.enable", json!({})).await;
            let _ = cdp.call("Runtime.enable", json!({})).await;
            let _ = cdp.call("Network.enable", json!({})).await;
            let _ = cdp.call("Runtime.enable", json!({})).await;
            let _ = cdp
                .call(
                    "Emulation.setDeviceMetricsOverride",
                    json!({
                        "width": cfg.viewport.width,
                        "height": cfg.viewport.height,
                        "deviceScaleFactor": 1,
                        "mobile": false
                    }),
                )
                .await;

            let mut last_url = cfg
                .url
                .as_deref()
                .map(|u| ctx.interpolate_str(u))
                .unwrap_or_default();

            let first_is_goto = cfg
                .steps
                .first()
                .is_some_and(|s| s.action.eq_ignore_ascii_case("goto"));
            if !last_url.is_empty() && !first_is_goto {
                cdp.call("Page.navigate", json!({ "url": last_url })).await?;
                wait_for_ready_state(&mut cdp, 5000).await;
            }

            let mut outcomes: Vec<AssertionOutcome> = Vec::new();
            let mut eval_results: Vec<Value> = Vec::new();
            let mut step_error: Option<String> = None;

            for step in &cfg.steps {
                let action = step.action.trim().to_ascii_lowercase();
                match action.as_str() {
                    "goto" => {
                        let target = step
                            .url
                            .as_deref()
                            .map(|u| ctx.interpolate_str(u))
                            .filter(|u| !u.is_empty())
                            .unwrap_or_else(|| last_url.clone());
                        if target.is_empty() {
                            step_error = Some("Browser step 'goto' requires url".to_string());
                            break;
                        }
                        last_url = target.clone();
                        if let Err(e) = cdp.call("Page.navigate", json!({ "url": target })).await {
                            step_error = Some(e.to_string());
                            break;
                        }
                        wait_for_ready_state(&mut cdp, step.timeout_ms.unwrap_or(5000)).await;
                    }
                    "click" => {
                        let sel = step.selector.as_deref().unwrap_or("");
                        let q_sel = serde_json::to_string(&ctx.interpolate_str(sel))?;
                        let js = format!(
                            "(() => {{ const el = document.querySelector({q_sel}); if (!el) return false; el.click(); return true; }})()"
                        );
                        match cdp.eval(&js).await {
                            Ok(Value::Bool(true)) => {}
                            Ok(_) => {
                                step_error = Some(format!("Element not found for click: {sel}"));
                                break;
                            }
                            Err(e) => {
                                step_error = Some(e.to_string());
                                break;
                            }
                        }
                    }
                    "fill" => {
                        let sel = step.selector.as_deref().unwrap_or("");
                        let val = step.value.as_deref().unwrap_or("");
                        let q_sel = serde_json::to_string(&ctx.interpolate_str(sel))?;
                        let q_val = serde_json::to_string(&ctx.interpolate_str(val))?;
                        let js = format!(
                            "(() => {{ const el = document.querySelector({q_sel}); if (!el) return false; el.focus(); el.value = {q_val}; el.dispatchEvent(new Event('input', {{ bubbles: true }})); el.dispatchEvent(new Event('change', {{ bubbles: true }})); return true; }})()"
                        );
                        match cdp.eval(&js).await {
                            Ok(Value::Bool(true)) => {}
                            Ok(_) => {
                                step_error = Some(format!("Element not found for fill: {sel}"));
                                break;
                            }
                            Err(e) => {
                                step_error = Some(e.to_string());
                                break;
                            }
                        }
                    }
                    "wait_for" => {
                        let sel = step.selector.as_deref().unwrap_or("");
                        let q_sel = serde_json::to_string(&ctx.interpolate_str(sel))?;
                        let js = format!("Boolean(document.querySelector({q_sel}))");
                        let deadline =
                            Instant::now() + Duration::from_millis(step.timeout_ms.unwrap_or(5000));
                        let mut found = false;
                        while Instant::now() < deadline {
                            if let Ok(Value::Bool(true)) = cdp.eval(&js).await {
                                found = true;
                                break;
                            }
                            tokio::time::sleep(Duration::from_millis(100)).await;
                        }
                        if !found {
                            step_error = Some(format!("Timed out waiting for selector '{sel}'"));
                            break;
                        }
                    }
                    "assert_text" => {
                        let sel = step.selector.as_deref().unwrap_or("body");
                        let rendered_sel = ctx.interpolate_str(sel);
                        let q_sel = serde_json::to_string(&rendered_sel)?;
                        let js = format!(
                            "(() => {{ const el = document.querySelector({q_sel}); return el ? (el.innerText ?? el.textContent ?? '') : null; }})()"
                        );
                        let actual_text = match cdp.eval(&js).await {
                            Ok(Value::String(s)) => s,
                            Ok(Value::Null) => String::new(),
                            Ok(other) => other.to_string(),
                            Err(e) => {
                                step_error = Some(e.to_string());
                                break;
                            }
                        };

                        let (passed, expected_desc, msg) = if let Some(ref exact_raw) = step.exact
                        {
                            let expected = ctx.interpolate_str(exact_raw);
                            let ok = actual_text.trim() == expected.trim();
                            let msg = if ok {
                                format!("Selector '{rendered_sel}' text matched '{expected}'")
                            } else {
                                format!(
                                    "Selector '{rendered_sel}' expected exact '{expected}', got '{}'",
                                    actual_text.trim()
                                )
                            };
                            (ok, expected, msg)
                        } else {
                            let expected = step
                                .contains
                                .as_deref()
                                .map(|c| ctx.interpolate_str(c))
                                .unwrap_or_default();
                            let ok = actual_text.contains(&expected);
                            let msg = if ok {
                                format!("Selector '{rendered_sel}' contains '{expected}'")
                            } else {
                                format!(
                                    "Selector '{rendered_sel}' missing '{expected}' (got '{}')",
                                    actual_text.trim()
                                )
                            };
                            (ok, expected, msg)
                        };

                        outcomes.push(AssertionOutcome {
                            rule_id: None,
                            assertion_type: "browser:assert_text".to_string(),
                            target: rendered_sel,
                            passed,
                            expected: expected_desc,
                            actual: actual_text.chars().take(300).collect(),
                            message: msg,
                        });
                    }
                    "eval" => {
                        let raw_script = step.script.as_deref().unwrap_or("null");
                        let rendered_script = ctx.interpolate_str(raw_script);
                        match cdp.eval(&rendered_script).await {
                            Ok(val) => eval_results.push(val),
                            Err(e) => {
                                step_error = Some(e.to_string());
                                break;
                            }
                        }
                    }
                    other => {
                        step_error = Some(format!("Unsupported browser step action '{other}'"));
                        break;
                    }
                }
            }

            if let Some(ref err_msg) = step_error {
                outcomes.push(AssertionOutcome {
                    rule_id: None,
                    assertion_type: "browser:step".to_string(),
                    target: "page".to_string(),
                    passed: false,
                    expected: "step completes".to_string(),
                    actual: err_msg.clone(),
                    message: err_msg.clone(),
                });
            }

            let title = cdp
                .eval("document.title ?? ''")
                .await
                .ok()
                .and_then(|v| v.as_str().map(String::from))
                .unwrap_or_default();
            let body_raw = cdp
                .eval("document.body ? (document.body.innerText ?? '') : ''")
                .await
                .ok()
                .and_then(|v| v.as_str().map(String::from))
                .unwrap_or_default();

            let any_failed = outcomes.iter().any(|o| !o.passed);
            let mode = cfg.screenshot.trim().to_ascii_lowercase();
            let should_capture = mode == "always" || (mode == "on_failure" && any_failed);
            let screenshot_b64 = if should_capture {
                cdp.call("Page.captureScreenshot", json!({ "format": "png" }))
                    .await
                    .ok()
                    .and_then(|res| {
                        res.get("data")
                            .and_then(|d| d.as_str())
                            .map(String::from)
                    })
                    .filter(|b64| b64.len() <= MAX_SCREENSHOT_B64_BYTES)
            } else {
                None
            };

            let console_errors = std::mem::take(&mut cdp.console_errors);
            let failed_requests = std::mem::take(&mut cdp.failed_requests);
            cdp.close().await;

            let bytes = body_raw.as_bytes();
            let truncated = bytes.len() > MAX_BODY_BYTES;
            let body = if truncated {
                String::from_utf8_lossy(&bytes[..MAX_BODY_BYTES]).into_owned()
            } else {
                body_raw
            };

            let latency_ms = start.elapsed().as_millis() as u64;
            let mut extra = json!({
                "title": title,
                "steps_executed": cfg.steps.len(),
                "eval_results": eval_results,
            });
            if let Some(b64) = screenshot_b64 {
                extra["screenshot_png_base64"] = Value::String(b64);
            }

            let output = NodeOutput {
                status_code: Some(if step_error.is_none() { 200 } else { 500 }),
                exit_code: None,
                stdout: None,
                stderr: None,
                latency_ms,
                headers: HashMap::new(),
                body,
                body_json: None,
                truncated,
                request_url: if last_url.is_empty() {
                    None
                } else {
                    Some(last_url)
                },
                request_method: Some("BROWSER".to_string()),
                request_headers: HashMap::new(),
                extra,
                console_errors,
                failed_requests,
            };

            Ok::<_, anyhow::Error>((output, outcomes))
        })
        .await
        .map_err(|_| anyhow!("Browser execution timed out after {} ms", cfg.timeout_ms))??;

        Ok(result)
    }

    async fn resolve_remote_cdp_ws(&self, raw: &str) -> Result<String> {
        if raw.starts_with("ws://") || raw.starts_with("wss://") {
            return Ok(raw.to_string());
        }
        if raw.starts_with("http://") || raw.starts_with("https://") {
            let base = raw.trim_end_matches('/');
            if let Ok(resp) = self.http.put(format!("{base}/json/new?about:blank")).send().await {
                if let Ok(val) = resp.json::<Value>().await {
                    if let Some(ws) = val.get("webSocketDebuggerUrl").and_then(|v| v.as_str()) {
                        return Ok(ws.to_string());
                    }
                }
            }
            let ver: Value = self
                .http
                .get(format!("{base}/json/version"))
                .send()
                .await?
                .json()
                .await?;
            if let Some(ws) = ver.get("webSocketDebuggerUrl").and_then(|v| v.as_str()) {
                return Ok(ws.to_string());
            }
            anyhow::bail!("Could not resolve webSocketDebuggerUrl from '{raw}'");
        }
        anyhow::bail!("Invalid cdp_url '{raw}' (expected ws://, wss://, http://, or https://)")
    }

    async fn launch_local_chrome(&self) -> Result<(String, LocalBrowserGuard)> {
        let bin = find_chrome_binary().ok_or_else(|| {
            anyhow!(
                "Chrome/Chromium binary not found; install Chromium or set VERIKNOT_CHROME_BIN / cdp_url"
            )
        })?;

        let user_data_dir = std::env::temp_dir().join(format!("veriknot-chrome-{}", Uuid::new_v4()));
        std::fs::create_dir_all(&user_data_dir)?;

        let mut child = Command::new(&bin)
            .args([
                "--headless=new",
                "--remote-debugging-port=0",
                "--no-sandbox",
                "--disable-gpu",
                "--disable-dev-shm-usage",
                &format!("--user-data-dir={}", user_data_dir.display()),
                "about:blank",
            ])
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .map_err(|e| anyhow!("Failed to launch Chromium '{bin}': {e}"))?;

        let stderr = child
            .stderr
            .take()
            .ok_or_else(|| anyhow!("Missing stderr pipe from Chromium"))?;
        let mut lines = BufReader::new(stderr).lines();
        let mut ws_url: Option<String> = None;

        let deadline = tokio::time::sleep(Duration::from_secs(10));
        tokio::pin!(deadline);
        loop {
            tokio::select! {
                _ = &mut deadline => break,
                line_res = lines.next_line() => {
                    match line_res {
                        Ok(Some(line)) => {
                            if let Some(pos) = line.find("ws://") {
                                ws_url = Some(line[pos..].trim().to_string());
                                break;
                            }
                        }
                        _ => break,
                    }
                }
            }
        }

        let guard = LocalBrowserGuard {
            child,
            user_data_dir,
        };
        let browser_ws =
            ws_url.ok_or_else(|| anyhow!("Timed out waiting for Chromium DevTools WebSocket URL"))?;

        // Try to open a dedicated page target via HTTP /json/new on the debugging port
        if let Some(port) = browser_ws
            .strip_prefix("ws://127.0.0.1:")
            .or_else(|| browser_ws.strip_prefix("ws://localhost:"))
            .and_then(|rest| rest.split('/').next())
        {
            if let Ok(page_ws) = self
                .resolve_remote_cdp_ws(&format!("http://127.0.0.1:{port}"))
                .await
            {
                return Ok((page_ws, guard));
            }
        }

        Ok((browser_ws, guard))
    }
}

#[async_trait]
impl NodeRunner for BrowserActRunner {
    fn node_type(&self) -> &'static str {
        "browser_act"
    }

    async fn execute(&self, node: &NodeSpec, ctx: &ExecutionContext) -> Result<NodeOutput> {
        let (output, _) = self.execute_browser(node, ctx, true).await?;
        Ok(output)
    }
}

async fn wait_for_ready_state(cdp: &mut CdpClient, timeout_ms: u64) {
    let deadline = Instant::now() + Duration::from_millis(timeout_ms.min(5000));
    while Instant::now() < deadline {
        if let Ok(Value::String(state)) = cdp.eval("document.readyState").await {
            if state == "complete" || state == "interactive" {
                break;
            }
        }
        tokio::time::sleep(Duration::from_millis(80)).await;
    }
}

fn find_chrome_binary() -> Option<String> {
    if let Ok(env_bin) = std::env::var("VERIKNOT_CHROME_BIN") {
        let trimmed = env_bin.trim();
        if !trimmed.is_empty() {
            return Some(trimmed.to_string());
        }
    }
    let candidates = [
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        "google-chrome",
        "chromium",
        "chromium-browser",
    ];
    for c in candidates {
        if c.starts_with('/') {
            if std::path::Path::new(c).exists() {
                return Some(c.to_string());
            }
        } else if which_in_path(c) {
            return Some(c.to_string());
        }
    }
    None
}

fn which_in_path(bin: &str) -> bool {
    let Ok(path_var) = std::env::var("PATH") else {
        return false;
    };
    std::env::split_paths(&path_var).any(|dir| dir.join(bin).is_file())
}
