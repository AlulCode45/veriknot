use crate::NodeRunner;
use anyhow::{anyhow, Result};
use async_trait::async_trait;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::time::{Duration, Instant};
use veriknot_core::{AssertionOutcome, ExecutionContext, NodeOutput, NodeSpec};

const MAX_BODY_BYTES: usize = 256 * 1024;
const DEFAULT_GRAPHQL_TIMEOUT_MS: u64 = 15_000;

#[derive(Debug, Deserialize)]
struct GraphqlConfig {
    url: String,
    query: String,
    #[serde(default)]
    operation_name: Option<String>,
    #[serde(default)]
    variables: Option<Value>,
    #[serde(default)]
    headers: HashMap<String, String>,
    #[serde(default = "default_true")]
    fail_on_graphql_errors: bool,
    #[serde(default = "default_graphql_timeout")]
    timeout_ms: u64,
}

fn default_true() -> bool {
    true
}

fn default_graphql_timeout() -> u64 {
    DEFAULT_GRAPHQL_TIMEOUT_MS
}

/// Executes GraphQL queries and mutations for `graphql_act` nodes.
pub struct GraphqlActRunner {
    client: reqwest::Client,
}

impl Default for GraphqlActRunner {
    fn default() -> Self {
        Self::new()
    }
}

impl GraphqlActRunner {
    pub fn new() -> Self {
        let client = reqwest::Client::builder()
            .user_agent(concat!("VeriKnot/", env!("CARGO_PKG_VERSION")))
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .expect("reqwest client");
        Self { client }
    }

    pub async fn execute_graphql(
        &self,
        node: &NodeSpec,
        ctx: &ExecutionContext,
    ) -> Result<(NodeOutput, Vec<AssertionOutcome>)> {
        let cfg: GraphqlConfig = serde_json::from_value(node.config.clone())
            .map_err(|e| anyhow!("Invalid graphql_act config in node '{}': {e}", node.id))?;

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
        let query = ctx.interpolate_str(&cfg.query);
        let operation_name = cfg
            .operation_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| ctx.interpolate_str(s));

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

        let mut payload = serde_json::Map::new();
        payload.insert("query".to_string(), Value::String(query));
        if let Some(ref op) = operation_name {
            payload.insert("operationName".to_string(), Value::String(op.clone()));
        }
        if let Some(ref vars) = cfg.variables {
            payload.insert("variables".to_string(), ctx.interpolate_json(vars));
        }

        let start = Instant::now();
        let resp = self
            .client
            .post(&url)
            .headers(req_headers)
            .timeout(Duration::from_millis(cfg.timeout_ms.max(100)))
            .json(&Value::Object(payload))
            .send()
            .await?;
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
            serde_json::from_str::<Value>(&body).ok()
        } else {
            None
        };

        let graphql_errors: Vec<String> = body_json
            .as_ref()
            .and_then(|j| j.get("errors"))
            .and_then(|e| e.as_array())
            .map(|arr| {
                arr.iter()
                    .map(|item| {
                        item.get("message")
                            .and_then(|m| m.as_str())
                            .map(String::from)
                            .unwrap_or_else(|| item.to_string())
                    })
                    .collect()
            })
            .unwrap_or_default();

        let mut outcomes = Vec::new();
        if cfg.fail_on_graphql_errors {
            if graphql_errors.is_empty() {
                outcomes.push(AssertionOutcome {
                    rule_id: None,
                    assertion_type: "graphql:no_errors".to_string(),
                    target: "$.errors".to_string(),
                    passed: true,
                    expected: "no GraphQL errors".to_string(),
                    actual: "none".to_string(),
                    message: "GraphQL response returned no errors".to_string(),
                });
            } else {
                let joined = graphql_errors.join("; ");
                outcomes.push(AssertionOutcome {
                    rule_id: None,
                    assertion_type: "graphql:no_errors".to_string(),
                    target: "$.errors".to_string(),
                    passed: false,
                    expected: "no GraphQL errors".to_string(),
                    actual: joined.clone(),
                    message: format!("GraphQL errors: {joined}"),
                });
            }
        }

        let output = NodeOutput {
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
            request_method: Some("GRAPHQL".to_string()),
            request_headers: recorded_req_headers,
            extra: json!({
                "operation_name": operation_name,
                "graphql_errors": graphql_errors,
            }),
            ..Default::default()
        };

        Ok((output, outcomes))
    }
}

#[async_trait]
impl NodeRunner for GraphqlActRunner {
    fn node_type(&self) -> &'static str {
        "graphql_act"
    }

    async fn execute(&self, node: &NodeSpec, ctx: &ExecutionContext) -> Result<NodeOutput> {
        let (output, _) = self.execute_graphql(node, ctx).await?;
        Ok(output)
    }
}
