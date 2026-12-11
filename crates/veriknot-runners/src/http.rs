use crate::NodeRunner;
use anyhow::{anyhow, Result};
use async_trait::async_trait;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use reqwest::Method;
use serde::Deserialize;
use std::collections::HashMap;
use std::time::{Duration, Instant};
use veriknot_core::{ExecutionContext, NodeOutput, NodeSpec};

const MAX_BODY_BYTES: usize = 256 * 1024;
const DEFAULT_TIMEOUT_MS: u64 = 15_000;

#[derive(Debug, Deserialize)]
struct HttpConfig {
    #[serde(default = "default_method")]
    method: String,
    url: String,
    #[serde(default)]
    headers: HashMap<String, String>,
    #[serde(default)]
    body_json: Option<serde_json::Value>,
    #[serde(default)]
    body_raw: Option<String>,
    #[serde(default = "default_timeout_ms")]
    timeout_ms: u64,
    #[serde(default = "default_true")]
    follow_redirects: bool,
}

fn default_method() -> String {
    "GET".to_string()
}

fn default_timeout_ms() -> u64 {
    DEFAULT_TIMEOUT_MS
}

fn default_true() -> bool {
    true
}

/// Executes HTTP/REST requests for `http_act` nodes.
pub struct HttpActRunner {
    client: reqwest::Client,
    no_redirect_client: reqwest::Client,
}

impl Default for HttpActRunner {
    fn default() -> Self {
        Self::new()
    }
}

impl HttpActRunner {
    pub fn new() -> Self {
        let client = reqwest::Client::builder()
            .user_agent(concat!("VeriKnot/", env!("CARGO_PKG_VERSION")))
            .build()
            .expect("reqwest client");
        let no_redirect_client = reqwest::Client::builder()
            .user_agent(concat!("VeriKnot/", env!("CARGO_PKG_VERSION")))
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .expect("reqwest no-redirect client");
        Self {
            client,
            no_redirect_client,
        }
    }
}

#[async_trait]
impl NodeRunner for HttpActRunner {
    fn node_type(&self) -> &'static str {
        "http_act"
    }

    async fn execute(&self, node: &NodeSpec, ctx: &ExecutionContext) -> Result<NodeOutput> {
        let cfg: HttpConfig = serde_json::from_value(node.config.clone())
            .map_err(|e| anyhow!("Invalid http_act config in node '{}': {e}", node.id))?;

        let method = Method::from_bytes(cfg.method.trim().to_ascii_uppercase().as_bytes())
            .map_err(|e| anyhow!("Invalid HTTP method '{}': {e}", cfg.method))?;
        let url = ctx.interpolate_str(&cfg.url).trim().to_string();
        if url.is_empty() {
            anyhow::bail!("Invalid URL in node '{}': URL cannot be empty", node.id);
        }
        if url.contains("{{") && url.contains("}}") {
            anyhow::bail!(
                "Invalid URL '{url}' in node '{}': contains unresolved template placeholder (check Arrange vars or Environment)",
                node.id
            );
        }
        reqwest::Url::parse(&url).map_err(|e| {
            anyhow!(
                "Invalid URL '{url}' in node '{}': {e} (expected http:// or https://)",
                node.id
            )
        })?;

        let mut req_headers = HeaderMap::new();
        let mut recorded_req_headers = HashMap::new();
        for (k, v) in &cfg.headers {
            let rendered_v = ctx.interpolate_str(v);
            recorded_req_headers.insert(k.clone(), rendered_v.clone());
            let name = HeaderName::from_bytes(k.as_bytes())
                .map_err(|e| anyhow!("Invalid header name '{k}': {e}"))?;
            let val = HeaderValue::from_str(&rendered_v)
                .map_err(|e| anyhow!("Invalid header value for '{k}': {e}"))?;
            req_headers.insert(name, val);
        }

        if let Some(ref tid) = ctx.trace_id {
            if !req_headers.contains_key("traceparent") {
                let span_id = &uuid::Uuid::new_v4().simple().to_string()[..16];
                let tp = format!("00-{tid}-{span_id}-01");
                if let Ok(val) = HeaderValue::from_str(&tp) {
                    req_headers.insert(HeaderName::from_static("traceparent"), val);
                    recorded_req_headers.insert("traceparent".to_string(), tp);
                }
            }
            if !req_headers.contains_key("x-veriknot-synthetic") {
                req_headers.insert(
                    HeaderName::from_static("x-veriknot-synthetic"),
                    HeaderValue::from_static("true"),
                );
                recorded_req_headers.insert("x-veriknot-synthetic".to_string(), "true".to_string());
            }
            if let Some(ref fid) = ctx.flow_id {
                if !req_headers.contains_key("x-veriknot-flow-id") {
                    if let Ok(val) = HeaderValue::from_str(fid) {
                        req_headers.insert(HeaderName::from_static("x-veriknot-flow-id"), val);
                        recorded_req_headers.insert("x-veriknot-flow-id".to_string(), fid.clone());
                    }
                }
            }
        }

        let client = if cfg.follow_redirects {
            &self.client
        } else {
            &self.no_redirect_client
        };

        let mut builder = client
            .request(method.clone(), &url)
            .headers(req_headers)
            .timeout(Duration::from_millis(cfg.timeout_ms));

        if let Some(json_val) = &cfg.body_json {
            let interpolated = ctx.interpolate_json(json_val);
            builder = builder.json(&interpolated);
        } else if let Some(raw) = &cfg.body_raw {
            builder = builder.body(ctx.interpolate_str(raw));
        }

        let start = Instant::now();
        let resp = builder.send().await?;
        let status_code = resp.status().as_u16();

        let mut resp_headers = HashMap::new();
        for (k, v) in resp.headers() {
            if let Ok(s) = v.to_str() {
                resp_headers.insert(k.to_string(), s.to_string());
            }
        }

        let bytes = resp.bytes().await?;
        let latency_ms = start.elapsed().as_millis() as u64;

        let truncated = bytes.len() > MAX_BODY_BYTES;
        let slice = if truncated {
            &bytes[..MAX_BODY_BYTES]
        } else {
            &bytes[..]
        };
        let body = String::from_utf8_lossy(slice).into_owned();
        let body_json = if !truncated {
            serde_json::from_str::<serde_json::Value>(&body).ok()
        } else {
            None
        };

        Ok(NodeOutput {
            status_code: Some(status_code),
            exit_code: None,
            stdout: None,
            stderr: None,
            latency_ms,
            headers: resp_headers,
            body,
            body_json,
            truncated,
            request_url: Some(url),
            request_method: Some(method.to_string()),
            request_headers: recorded_req_headers,
            extra: serde_json::Value::Null,
            ..Default::default()
        })
    }
}
