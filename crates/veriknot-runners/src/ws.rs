use crate::NodeRunner;
use anyhow::{anyhow, Result};
use async_trait::async_trait;
use futures_util::{SinkExt, StreamExt};
use serde::Deserialize;
use serde_json::json;
use std::collections::HashMap;
use std::time::{Duration, Instant};
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::{HeaderName, HeaderValue};
use tokio_tungstenite::tungstenite::Message;
use veriknot_core::{ExecutionContext, NodeOutput, NodeSpec};

const MAX_BODY_BYTES: usize = 256 * 1024;
const DEFAULT_WS_TIMEOUT_MS: u64 = 10_000;

#[derive(Debug, Deserialize)]
struct WsConfig {
    url: String,
    #[serde(default)]
    headers: HashMap<String, String>,
    #[serde(default)]
    send_messages: Vec<String>,
    #[serde(default = "default_expect_messages")]
    expect_messages: usize,
    #[serde(default = "default_ws_timeout")]
    timeout_ms: u64,
}

fn default_expect_messages() -> usize {
    1
}

fn default_ws_timeout() -> u64 {
    DEFAULT_WS_TIMEOUT_MS
}

/// Executes WebSocket handshake, send, and receive checks for `ws_act` nodes.
pub struct WsActRunner;

impl Default for WsActRunner {
    fn default() -> Self {
        Self::new()
    }
}

impl WsActRunner {
    pub fn new() -> Self {
        Self
    }
}

#[async_trait]
impl NodeRunner for WsActRunner {
    fn node_type(&self) -> &'static str {
        "ws_act"
    }

    async fn execute(&self, node: &NodeSpec, ctx: &ExecutionContext) -> Result<NodeOutput> {
        let cfg: WsConfig = serde_json::from_value(node.config.clone())
            .map_err(|e| anyhow!("Invalid ws_act config in node '{}': {e}", node.id))?;

        let url = ctx.interpolate_str(&cfg.url);
        let mut request = url
            .as_str()
            .into_client_request()
            .map_err(|e| anyhow!("Invalid WebSocket URL '{url}': {e}"))?;

        let mut recorded_req_headers = HashMap::new();
        for (k, v) in &cfg.headers {
            let rendered_v = ctx.interpolate_str(v);
            recorded_req_headers.insert(k.clone(), rendered_v.clone());
            let name = HeaderName::from_bytes(k.as_bytes())
                .map_err(|e| anyhow!("Invalid header name '{k}': {e}"))?;
            let val = HeaderValue::from_str(&rendered_v)
                .map_err(|e| anyhow!("Invalid header value for '{k}': {e}"))?;
            request.headers_mut().insert(name, val);
        }

        let rendered_sends: Vec<String> = cfg
            .send_messages
            .iter()
            .map(|m| ctx.interpolate_str(m))
            .collect();

        let timeout_dur = Duration::from_millis(cfg.timeout_ms.max(100));
        let start = Instant::now();

        let (handshake_status, resp_headers, received) =
            tokio::time::timeout(timeout_dur, async {
                let (mut ws_stream, resp) = tokio_tungstenite::connect_async(request)
                    .await
                    .map_err(|e| anyhow!("WebSocket connection failed: {e}"))?;

                let status = resp.status().as_u16();
                let mut headers_map = HashMap::new();
                for (k, v) in resp.headers() {
                    if let Ok(s) = v.to_str() {
                        headers_map.insert(k.to_string(), s.to_string());
                    }
                }

                for msg in &rendered_sends {
                    ws_stream
                        .send(Message::Text(msg.clone().into()))
                        .await
                        .map_err(|e| anyhow!("WebSocket send failed: {e}"))?;
                }

                let mut collected = Vec::new();
                while collected.len() < cfg.expect_messages {
                    match ws_stream.next().await {
                        Some(Ok(Message::Text(txt))) => collected.push(txt.to_string()),
                        Some(Ok(Message::Binary(bin))) => {
                            collected.push(String::from_utf8_lossy(&bin).into_owned())
                        }
                        Some(Ok(Message::Ping(p))) => {
                            let _ = ws_stream.send(Message::Pong(p)).await;
                        }
                        Some(Ok(Message::Pong(_))) => {}
                        Some(Ok(Message::Close(_))) | None => break,
                        Some(Ok(Message::Frame(_))) => {}
                        Some(Err(e)) => return Err(anyhow!("WebSocket read error: {e}")),
                    }
                }

                let _ = ws_stream.send(Message::Close(None)).await;
                Ok::<_, anyhow::Error>((status, headers_map, collected))
            })
            .await
            .map_err(|_| anyhow!("WebSocket timed out after {} ms", cfg.timeout_ms))??;

        let latency_ms = start.elapsed().as_millis() as u64;

        if cfg.expect_messages > 0 && received.len() < cfg.expect_messages {
            anyhow::bail!(
                "Expected {} WebSocket message(s), received {}",
                cfg.expect_messages,
                received.len()
            );
        }

        let raw_body = if received.len() <= 1 {
            received.first().cloned().unwrap_or_default()
        } else {
            received.join("\n")
        };

        let bytes = raw_body.as_bytes();
        let truncated = bytes.len() > MAX_BODY_BYTES;
        let slice = if truncated {
            &bytes[..MAX_BODY_BYTES]
        } else {
            bytes
        };
        let body = String::from_utf8_lossy(slice).into_owned();
        let body_json = if !truncated {
            received
                .last()
                .and_then(|last| serde_json::from_str::<serde_json::Value>(last).ok())
        } else {
            None
        };

        Ok(NodeOutput {
            status_code: Some(handshake_status),
            exit_code: None,
            stdout: None,
            stderr: None,
            latency_ms,
            headers: resp_headers,
            body,
            body_json,
            truncated,
            request_url: Some(url),
            request_method: Some("WS".to_string()),
            request_headers: recorded_req_headers,
            extra: json!({
                "received_count": received.len(),
                "messages": received,
            }),
            ..Default::default()
        })
    }
}
