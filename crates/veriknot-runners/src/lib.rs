pub mod adapter;
pub mod browser;
pub mod cli;
pub mod executor;
pub mod graphql;
pub mod http;
pub mod net;
pub mod policy;
pub mod ws;

pub use adapter::AdapterActRunner;
pub use browser::BrowserActRunner;
pub use cli::CliActRunner;
pub use executor::FlowExecutor;
pub use graphql::GraphqlActRunner;
pub use http::HttpActRunner;
pub use net::{DnsActRunner, TcpActRunner, TlsActRunner};
pub use policy::NetworkPolicy;
pub use ws::WsActRunner;

use anyhow::Result;
use async_trait::async_trait;
use veriknot_core::{ExecutionContext, NodeOutput, NodeSpec};

/// Trait implemented by all VeriKnot node execution runners (HTTP, CLI, future adapters).
#[async_trait]
pub trait NodeRunner: Send + Sync {
    fn node_type(&self) -> &'static str;
    async fn execute(&self, node: &NodeSpec, ctx: &ExecutionContext) -> Result<NodeOutput>;
}

/// Resolves a referenced flow by ID for `subflow` node execution.
#[async_trait]
pub trait FlowResolver: Send + Sync {
    async fn resolve_flow(&self, flow_id: &str) -> Result<Option<veriknot_core::FlowSpec>>;
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        http::HeaderMap,
        routing::{get, post},
        Json, Router,
    };
    use serde_json::{json, Value};
    use std::collections::HashMap;
    use std::sync::atomic::{AtomicU32, Ordering};
    use std::sync::Arc;
    use tokio::net::TcpListener;
    use veriknot_core::{parse_flow_yaml, RunStatus};

    async fn spawn_mock_server() -> String {
        let flaky_counter = Arc::new(AtomicU32::new(0));
        let counter_clone = flaky_counter.clone();

        let app = Router::new()
            .route(
                "/api/login",
                post(|| async {
                    Json(json!({
                        "data": { "access_token": "jwt-mock-999" }
                    }))
                }),
            )
            .route(
                "/api/me",
                get(|headers: HeaderMap| async move {
                    let auth = headers
                        .get("authorization")
                        .and_then(|v| v.to_str().ok())
                        .unwrap_or("");
                    if auth == "Bearer jwt-mock-999" {
                        Json(json!({ "id": 1, "role": "admin" }))
                    } else {
                        Json(json!({ "error": "unauthorized" }))
                    }
                }),
            )
            .route(
                "/api/flaky",
                get(move || {
                    let c = counter_clone.clone();
                    async move {
                        let n = c.fetch_add(1, Ordering::SeqCst);
                        if n == 0 {
                            (axum::http::StatusCode::INTERNAL_SERVER_ERROR, "boom")
                        } else {
                            (axum::http::StatusCode::OK, "recovered")
                        }
                    }
                }),
            )
            .route(
                "/api/large",
                get(|| async { "x".repeat(300 * 1024) }),
            );

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, app).await.unwrap();
        });
        format!("http://{addr}")
    }

    #[tokio::test]
    async fn tc004_http_chain_redaction_retry_and_truncation() {
        let base_url = spawn_mock_server().await;
        let yaml = r#"
schema_version: 1
id: mock-aaa-chain
name: "Mock AAA Chain"
retry_policy:
  max_retries: 1
  backoff_ms: 10
nodes:
  - id: arrange_cfg
    type: arrange
    aaa_role: arrange
    config:
      vars:
        email: "dev@veriknot.io"
  - id: login
    type: http_act
    aaa_role: arrange_act
    config:
      method: POST
      url: "{{env.BASE_URL}}/api/login"
      body_json:
        email: "{{vars.email}}"
        password: "{{secret.PASS}}"
    extract:
      token:
        type: jsonpath
        expr: "$.data.access_token"
    assertions:
      - type: status_code
        expect: 200
  - id: me
    type: http_act
    aaa_role: act_assert
    config:
      method: GET
      url: "{{env.BASE_URL}}/api/me"
      headers:
        Authorization: "Bearer {{nodes.login.extract.token}}"
    assertions:
      - type: status_code
        expect: 200
      - type: regex
        target: body
        pattern: '"role"\s*:\s*"admin"'
  - id: verify_flaky
    type: http_act
    aaa_role: act_assert
    config:
      method: GET
      url: "{{env.BASE_URL}}/api/flaky"
    assertions:
      - type: status_code
        expect: 200
      - type: exact
        target: body
        expect: "recovered"
  - id: large_payload
    type: http_act
    aaa_role: act
    config:
      method: GET
      url: "{{env.BASE_URL}}/api/large"
    assertions:
      - type: status_code
        expect: 200
edges:
  - from: arrange_cfg
    source_port: pass
    to: login
  - from: login
    source_port: pass
    to: me
  - from: me
    source_port: pass
    to: verify_flaky
  - from: verify_flaky
    source_port: pass
    to: large_payload
"#;
        let flow = parse_flow_yaml(yaml).unwrap();
        let mut env = HashMap::new();
        env.insert("BASE_URL".into(), base_url);
        let mut secrets = HashMap::new();
        secrets.insert("PASS".into(), "top-secret-pw".into());

        let executor = FlowExecutor::new();
        let res = executor.execute(&flow, env, secrets).await.unwrap();
        assert_eq!(res.status, RunStatus::Passed);

        let me_node = res.nodes.iter().find(|n| n.node_id == "me").unwrap();
        let auth_header = me_node
            .output
            .as_ref()
            .unwrap()
            .request_headers
            .get("Authorization")
            .unwrap();
        assert_eq!(auth_header, "[REDACTED]");

        let flaky_node = res
            .nodes
            .iter()
            .find(|n| n.node_id == "verify_flaky")
            .unwrap();
        assert_eq!(flaky_node.attempts, 2);

        let large_node = res
            .nodes
            .iter()
            .find(|n| n.node_id == "large_payload")
            .unwrap();
        assert!(large_node.output.as_ref().unwrap().truncated);
        let _: Value = serde_json::to_value(&res).unwrap();
    }

    #[tokio::test]
    async fn tc004b_fail_port_routing_and_skipped_node() {
        let base_url = spawn_mock_server().await;
        let yaml = r#"
schema_version: 1
id: fail-routing
name: "Fail Port Routing"
nodes:
  - id: check_me
    type: http_act
    config:
      method: GET
      url: "{{env.BASE_URL}}/api/me"
    assertions:
      - type: status_code
        expect: 200
      - type: regex
        target: body
        pattern: '"role"\s*:\s*"admin"'
  - id: on_pass
    type: arrange
    config:
      vars:
        branch: "passed"
  - id: on_fail
    type: arrange
    config:
      vars:
        branch: "failed"
edges:
  - from: check_me
    source_port: pass
    to: on_pass
  - from: check_me
    source_port: fail
    to: on_fail
"#;
        let flow = parse_flow_yaml(yaml).unwrap();
        let mut env = HashMap::new();
        env.insert("BASE_URL".into(), base_url);

        let executor = FlowExecutor::new();
        let res = executor.execute(&flow, env, HashMap::new()).await.unwrap();
        assert_eq!(res.status, RunStatus::Failed);

        let pass_node = res.nodes.iter().find(|n| n.node_id == "on_pass").unwrap();
        assert_eq!(pass_node.status, RunStatus::Skipped);

        let fail_node = res.nodes.iter().find(|n| n.node_id == "on_fail").unwrap();
        assert_eq!(fail_node.status, RunStatus::Passed);
    }

    #[tokio::test]
    async fn tc010_cli_runner_json_schema_rhai_timeout_and_disable_flag() {
        let yaml = r#"
schema_version: 1
id: cli-check
name: "CLI Check"
nodes:
  - id: run_echo
    type: cli_act
    aaa_role: act_assert
    config:
      command: "echo"
      args: ['{"status":"ok","items":2}']
    assertions:
      - type: exit_code
        expect: 0
      - type: json_schema
        expect:
          type: object
          required: ["status", "items"]
      - type: rhai
        expr: "exit_code == 0 && json.items == 2"
edges: []
"#;
        let flow = parse_flow_yaml(yaml).unwrap();
        let executor = FlowExecutor::new();
        let res = executor
            .execute(&flow, HashMap::new(), HashMap::new())
            .await
            .unwrap();
        assert_eq!(res.status, RunStatus::Passed);
        assert_eq!(res.nodes[0].output.as_ref().unwrap().exit_code, Some(0));

        // Disabled CLI runner check
        let restricted = FlowExecutor::with_cli_runner(false);
        let blocked = restricted
            .execute(&flow, HashMap::new(), HashMap::new())
            .await
            .unwrap();
        assert_eq!(blocked.status, RunStatus::Failed);
        assert!(blocked.nodes[0]
            .error
            .as_deref()
            .unwrap()
            .contains("disabled"));

        // Timeout check
        let timeout_yaml = r#"
schema_version: 1
id: cli-timeout
name: "CLI Timeout"
nodes:
  - id: slow
    type: cli_act
    config:
      command: "sleep"
      args: ["5"]
      timeout_ms: 150
edges: []
"#;
        let timeout_flow = parse_flow_yaml(timeout_yaml).unwrap();
        let timeout_res = executor
            .execute(&timeout_flow, HashMap::new(), HashMap::new())
            .await
            .unwrap();
        assert_eq!(timeout_res.status, RunStatus::Failed);
        assert!(timeout_res.nodes[0]
            .error
            .as_deref()
            .unwrap()
            .contains("timed out"));
    }

    #[tokio::test]
    async fn tc011_adapter_act_executes_parses_outcomes_and_respects_disable_flag() {
        let yaml = r#"
schema_version: 1
id: adapter-chain
name: "Adapter Chain"
nodes:
  - id: run_jest
    type: adapter_act
    config:
      framework: jest
      command: "sh"
      args:
        - "-c"
        - "printf '%s' '{\"testResults\":[{\"assertionResults\":[{\"fullName\":\"math adds\",\"status\":\"passed\",\"duration\":4,\"failureMessages\":[]}]}]}'"
  - id: run_go
    type: adapter_act
    config:
      framework: go_test
      command: "sh"
      args:
        - "-c"
        - "printf '%s\n' '{\"Action\":\"output\",\"Package\":\"pkg/auth\",\"Test\":\"TestToken\",\"Output\":\"failed with {{secret.API_SECRET}}\"}' '{\"Action\":\"fail\",\"Package\":\"pkg/auth\",\"Test\":\"TestToken\",\"Elapsed\":0.01}' && exit 1"
  - id: only_on_pass
    type: arrange
    config:
      vars:
        ran: "yes"
edges:
  - from: run_jest
    source_port: pass
    to: run_go
  - from: run_go
    source_port: pass
    to: only_on_pass
"#;
        let flow = parse_flow_yaml(yaml).unwrap();
        let mut secrets = HashMap::new();
        secrets.insert("API_SECRET".to_string(), "super-secret-987".to_string());

        let executor = FlowExecutor::new();
        let res = executor
            .execute(&flow, HashMap::new(), secrets)
            .await
            .unwrap();
        assert_eq!(res.status, RunStatus::Failed);
        assert_eq!(res.nodes[0].node_id, "run_jest");
        assert_eq!(res.nodes[0].status, RunStatus::Passed);
        assert_eq!(res.nodes[0].assertions.len(), 1);
        assert_eq!(res.nodes[0].assertions[0].assertion_type, "adapter:jest");

        assert_eq!(res.nodes[1].node_id, "run_go");
        assert_eq!(res.nodes[1].status, RunStatus::Failed);
        assert_eq!(res.nodes[1].assertions.len(), 1);
        assert!(!res.nodes[1].assertions[0].passed);
        assert!(res.nodes[1].assertions[0].message.contains("[REDACTED]"));
        assert!(!res.nodes[1].assertions[0].message.contains("super-secret-987"));

        assert_eq!(res.nodes[2].node_id, "only_on_pass");
        assert_eq!(res.nodes[2].status, RunStatus::Skipped);

        // Restricted mode blocks adapter_act
        let restricted = FlowExecutor::with_cli_runner(false);
        let blocked = restricted
            .execute(&flow, HashMap::new(), HashMap::new())
            .await
            .unwrap();
        assert_eq!(blocked.status, RunStatus::Failed);
        assert!(blocked.nodes[0]
            .error
            .as_deref()
            .unwrap()
            .contains("disabled"));
    }

    #[tokio::test]
    async fn tc012_graphql_and_websocket_runners() {
        use futures_util::{SinkExt, StreamExt};
        use tokio_tungstenite::tungstenite::handshake::server::{Request, Response};
        use tokio_tungstenite::tungstenite::Message;

        // Mock GraphQL server
        let gql_app = Router::new().route(
            "/graphql",
            post(|Json(body): Json<Value>| async move {
                let query = body.get("query").and_then(|v| v.as_str()).unwrap_or("");
                if query.contains("failSecret") {
                    let token = body
                        .get("variables")
                        .and_then(|v| v.get("token"))
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    Json(json!({
                        "data": null,
                        "errors": [{ "message": format!("Denied for {token}") }]
                    }))
                } else {
                    Json(json!({
                        "data": { "health": { "ok": true, "service": "veriknot" } }
                    }))
                }
            }),
        );
        let gql_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let gql_addr = gql_listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(gql_listener, gql_app).await.unwrap();
        });

        // Mock WebSocket echo server verifying Authorization header
        let ws_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let ws_addr = ws_listener.local_addr().unwrap();
        tokio::spawn(async move {
            while let Ok((stream, _)) = ws_listener.accept().await {
                tokio::spawn(async move {
                    let mut authorized = false;
                    let callback = |req: &Request, resp: Response| {
                        if let Some(auth) = req.headers().get("authorization") {
                            if auth == "Bearer ws-token-123" {
                                authorized = true;
                            }
                        }
                        Ok(resp)
                    };
                    let mut ws = tokio_tungstenite::accept_hdr_async(stream, callback)
                        .await
                        .unwrap();
                    if authorized {
                        while let Some(Ok(msg)) = ws.next().await {
                            if let Message::Text(txt) = msg {
                                let reply = json!({ "echo": txt.to_string() }).to_string();
                                let _ = ws.send(Message::Text(reply.into())).await;
                                break;
                            }
                        }
                    }
                    let _ = ws.close(None).await;
                });
            }
        });

        let ok_yaml = format!(
            r#"
schema_version: 1
id: gql-ws-ok
name: "GraphQL & WS"
nodes:
  - id: gql_ok
    type: graphql_act
    config:
      url: "http://{gql_addr}/graphql"
      query: "query Health {{ health {{ ok service }} }}"
    assertions:
      - type: status_code
        expect: 200
      - type: jsonpath
        expr: "$.data.health.ok"
        operator: eq
        expect: true
  - id: ws_echo
    type: ws_act
    config:
      url: "ws://{ws_addr}/ws"
      headers:
        Authorization: "Bearer {{{{secret.WS_TOKEN}}}}"
      send_messages:
        - "ping-ok"
      expect_messages: 1
    assertions:
      - type: status_code
        expect: 101
      - type: jsonpath
        expr: "$.echo"
        operator: eq
        expect: "ping-ok"
edges:
  - from: gql_ok
    source_port: pass
    to: ws_echo
"#
        );

        let mut secrets = HashMap::new();
        secrets.insert("WS_TOKEN".to_string(), "ws-token-123".to_string());
        secrets.insert("GQL_SECRET".to_string(), "secret-gql-token".to_string());

        let executor = FlowExecutor::new();
        let ok_flow = parse_flow_yaml(&ok_yaml).unwrap();
        let ok_res = executor
            .execute(&ok_flow, HashMap::new(), secrets.clone())
            .await
            .unwrap();
        assert_eq!(ok_res.status, RunStatus::Passed);
        assert_eq!(ok_res.nodes[0].status, RunStatus::Passed);
        assert_eq!(ok_res.nodes[1].status, RunStatus::Passed);
        assert_eq!(
            ok_res.nodes[1]
                .output
                .as_ref()
                .unwrap()
                .request_headers
                .get("Authorization")
                .map(String::as_str),
            Some("[REDACTED]")
        );

        // GraphQL errors fail the node and redact secrets in error message
        let err_yaml = format!(
            r#"
schema_version: 1
id: gql-err
name: "GraphQL Error"
nodes:
  - id: gql_fail
    type: graphql_act
    config:
      url: "http://{gql_addr}/graphql"
      query: "query failSecret($token: String!) {{ secret(token: $token) }}"
      variables:
        token: "{{{{secret.GQL_SECRET}}}}"
      fail_on_graphql_errors: true
edges: []
"#
        );
        let err_flow = parse_flow_yaml(&err_yaml).unwrap();
        let err_res = executor
            .execute(&err_flow, HashMap::new(), secrets)
            .await
            .unwrap();
        assert_eq!(err_res.status, RunStatus::Failed);
        assert_eq!(err_res.nodes[0].status, RunStatus::Failed);
        assert!(err_res.nodes[0].assertions[0].message.contains("[REDACTED]"));
        assert!(!err_res.nodes[0].assertions[0]
            .message
            .contains("secret-gql-token"));
    }

    #[tokio::test]
    async fn tc013_browser_act_cdp_steps_assertions_and_screenshot() {
        use futures_util::{SinkExt, StreamExt};
        use tokio_tungstenite::tungstenite::Message;

        // Mock CDP WebSocket server
        let cdp_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let cdp_addr = cdp_listener.local_addr().unwrap();
        tokio::spawn(async move {
            while let Ok((stream, _)) = cdp_listener.accept().await {
                tokio::spawn(async move {
                    let mut ws = tokio_tungstenite::accept_async(stream).await.unwrap();
                    while let Some(Ok(msg)) = ws.next().await {
                        let Message::Text(txt) = msg else {
                            if matches!(msg, Message::Close(_)) {
                                break;
                            }
                            continue;
                        };
                        let req: Value = serde_json::from_str(txt.as_ref()).unwrap();
                        let id = req["id"].as_u64().unwrap();
                        let method = req["method"].as_str().unwrap_or("");
                        let result = match method {
                            "Runtime.evaluate" => {
                                let expr = req["params"]["expression"].as_str().unwrap_or("");
                                if expr.contains("document.readyState") {
                                    json!({ "result": { "value": "complete" } })
                                } else if expr.contains("document.title") {
                                    json!({ "result": { "value": "VeriKnot Demo App" } })
                                } else if expr.contains("document.body") {
                                    json!({ "result": { "value": "Welcome to VeriKnot Demo" } })
                                } else if expr.contains("Boolean(document.querySelector")
                                    || expr.contains("el.click()")
                                    || expr.contains("el.value =")
                                {
                                    json!({ "result": { "value": true } })
                                } else if expr.contains("innerText") {
                                    json!({ "result": { "value": "Dashboard Ready" } })
                                } else if expr.contains("window.location.pathname") {
                                    json!({ "result": { "value": "/dashboard" } })
                                } else {
                                    json!({ "result": { "value": null } })
                                }
                            }
                            "Page.captureScreenshot" => {
                                json!({ "data": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=" })
                            }
                            _ => json!({}),
                        };
                        let reply = json!({ "id": id, "result": result }).to_string();
                        if ws.send(Message::Text(reply.into())).await.is_err() {
                            break;
                        }
                    }
                });
            }
        });

        // 1. Passing E2E flow with screenshot: always
        let pass_yaml = format!(
            r#"
schema_version: 1
id: browser-pass
name: "Browser E2E Pass"
nodes:
  - id: e2e
    type: browser_act
    config:
      cdp_url: "ws://{cdp_addr}/devtools/page/1"
      url: "https://app.example.com/login"
      screenshot: always
      steps:
        - action: fill
          selector: "input[name=email]"
          value: "dev@veriknot.io"
        - action: click
          selector: "button[type=submit]"
        - action: wait_for
          selector: "h1"
        - action: assert_text
          selector: "h1"
          contains: "Dashboard Ready"
        - action: eval
          script: "window.location.pathname"
edges: []
"#
        );
        let executor = FlowExecutor::new();
        let pass_flow = parse_flow_yaml(&pass_yaml).unwrap();
        let pass_res = executor
            .execute(&pass_flow, HashMap::new(), HashMap::new())
            .await
            .unwrap();
        assert_eq!(pass_res.status, RunStatus::Passed);
        let out = pass_res.nodes[0].output.as_ref().unwrap();
        assert_eq!(out.extra["title"], "VeriKnot Demo App");
        assert!(out.extra["screenshot_png_base64"].as_str().is_some());

        // 2. Failing assert_text triggers screenshot on_failure & redacts secrets
        let fail_yaml = format!(
            r#"
schema_version: 1
id: browser-fail
name: "Browser E2E Fail"
nodes:
  - id: e2e_fail
    type: browser_act
    config:
      cdp_url: "ws://{cdp_addr}/devtools/page/2"
      url: "https://app.example.com"
      screenshot: on_failure
      steps:
        - action: assert_text
          selector: "h1"
          contains: "{{{{secret.EXPECTED_TEXT}}}}"
edges: []
"#
        );
        let mut secrets = HashMap::new();
        secrets.insert("EXPECTED_TEXT".to_string(), "TopSecretBanner99".to_string());
        let fail_flow = parse_flow_yaml(&fail_yaml).unwrap();
        let fail_res = executor
            .execute(&fail_flow, HashMap::new(), secrets)
            .await
            .unwrap();
        assert_eq!(fail_res.status, RunStatus::Failed);
        assert!(fail_res.nodes[0].assertions[0].message.contains("[REDACTED]"));
        assert!(!fail_res.nodes[0].assertions[0]
            .message
            .contains("TopSecretBanner99"));
        assert!(fail_res.nodes[0]
            .output
            .as_ref()
            .unwrap()
            .extra["screenshot_png_base64"]
            .as_str()
            .is_some());

        // 3. Restricted mode blocks local browser launch when cdp_url is omitted
        let local_yaml = r#"
schema_version: 1
id: browser-local
name: "Browser Local"
nodes:
  - id: e2e_local
    type: browser_act
    config:
      url: "https://example.com"
      steps: []
edges: []
"#;
        let restricted = FlowExecutor::with_cli_runner(false);
        let local_flow = parse_flow_yaml(local_yaml).unwrap();
        let blocked = restricted
            .execute(&local_flow, HashMap::new(), HashMap::new())
            .await
            .unwrap();
        assert_eq!(blocked.status, RunStatus::Failed);
        assert!(blocked.nodes[0]
            .error
            .as_deref()
            .unwrap()
            .contains("disabled"));
    }

    #[tokio::test]
    async fn tc014_tcp_dns_and_tls_runners_with_policy() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};

        // Local TCP banner server
        let tcp_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let tcp_addr = tcp_listener.local_addr().unwrap();
        tokio::spawn(async move {
            while let Ok((mut stream, _)) = tcp_listener.accept().await {
                tokio::spawn(async move {
                    let mut buf = [0u8; 32];
                    let _ = stream.read(&mut buf).await;
                    let _ = stream.write_all(b"PONG\r\n").await;
                });
            }
        });

        let yaml = format!(
            r#"
schema_version: 1
id: net-checks
name: "TCP & DNS"
nodes:
  - id: tcp_ping
    type: tcp_act
    config:
      host: "127.0.0.1"
      port: {port}
      send: "PING\r\n"
      expect_banner: true
    assertions:
      - type: contains
        target: body
        expect: "PONG"
  - id: dns_local
    type: dns_act
    config:
      host: "localhost"
      record_type: ANY
edges:
  - from: tcp_ping
    source_port: pass
    to: dns_local
"#,
            port = tcp_addr.port()
        );
        let flow = parse_flow_yaml(&yaml).unwrap();
        let res = FlowExecutor::new()
            .execute(&flow, HashMap::new(), HashMap::new())
            .await
            .unwrap();
        assert_eq!(res.status, RunStatus::Passed);
        assert_eq!(res.nodes[0].status, RunStatus::Passed);
        assert_eq!(res.nodes[1].status, RunStatus::Passed);

        // SSRF policy blocks tcp_act to loopback unless allowlisted
        let strict = FlowExecutor::with_policy(
            true,
            NetworkPolicy {
                block_private: true,
                allow_hosts: Vec::new(),
            },
        );
        let blocked = strict
            .execute(&flow, HashMap::new(), HashMap::new())
            .await
            .unwrap();
        assert_eq!(blocked.status, RunStatus::Failed);
        assert!(blocked.nodes[0]
            .error
            .as_deref()
            .unwrap()
            .contains("blocked by network policy"));

        // TLS expiry threshold check
        let ok_tls = crate::net::evaluate_tls_expiry(45, 14);
        assert!(ok_tls.passed);
        let warn_tls = crate::net::evaluate_tls_expiry(5, 14);
        assert!(!warn_tls.passed);
    }

    #[tokio::test]
    async fn execute_single_node_uses_seeded_upstream_extracts() {
        let base_url = spawn_mock_server().await;
        let yaml = format!(
            r#"
schema_version: 1
id: single-node-test
name: "Single Node Test"
nodes:
  - id: login
    type: http_act
    config:
      method: POST
      url: "{base_url}/api/login"
  - id: me
    type: http_act
    config:
      method: GET
      url: "{base_url}/api/me"
      headers:
        Authorization: "Bearer {{{{nodes.login.extract.token}}}}"
    assertions:
      - type: status_code
        expect: 200
      - type: regex
        target: body
        pattern: '"role"\s*:\s*"admin"'
edges:
  - from: login
    source_port: pass
    to: me
"#
        );
        let flow = parse_flow_yaml(&yaml).unwrap();
        let mut extracted = HashMap::new();
        extracted.insert("token".into(), "jwt-mock-999".into());
        let seed_prev = veriknot_core::NodeExecutionResult {
            node_id: "login".into(),
            node_type: "http_act".into(),
            status: RunStatus::Passed,
            teardown: false,
            duration_ms: 10,
            attempts: 1,
            output: Some(veriknot_core::NodeOutput::default()),
            extracted,
            assertions: Vec::new(),
            error: None,
        };

        let res = FlowExecutor::new()
            .execute_single_node(
                &flow,
                "me",
                HashMap::new(),
                HashMap::new(),
                HashMap::new(),
                &[seed_prev],
            )
            .await
            .unwrap();
        assert_eq!(res.status, RunStatus::Passed);
        assert_eq!(res.assertions.len(), 2);
        assert!(res.assertions.iter().all(|a| a.passed));
    }

    #[tokio::test]
    async fn paket_b_traceparent_delay_subflow_and_browser_diagnostics() {
        use futures_util::{SinkExt, StreamExt};
        use tokio_tungstenite::tungstenite::Message as WsMsg;

        // 1. OTel traceparent + x-veriknot-synthetic + delay + subflow
        let base_url = spawn_mock_server().await;

        struct MapResolver(HashMap<String, veriknot_core::FlowSpec>);
        #[async_trait::async_trait]
        impl FlowResolver for MapResolver {
            async fn resolve_flow(&self, flow_id: &str) -> Result<Option<veriknot_core::FlowSpec>> {
                Ok(self.0.get(flow_id).cloned())
            }
        }

        let login_flow = parse_flow_yaml(&format!(
            r#"
schema_version: 1
id: auth-subflow
name: "Auth Subflow"
nodes:
  - id: do_login
    type: http_act
    config:
      method: POST
      url: "{base_url}/api/login"
    extract:
      token:
        type: jsonpath
        expr: "$.data.access_token"
    assertions:
      - type: status_code
        expect: 200
edges: []
"#
        ))
        .unwrap();

        let cyclic_flow = parse_flow_yaml(
            r#"
schema_version: 1
id: cyclic-parent
name: "Cyclic"
nodes:
  - id: call_self
    type: subflow
    config:
      flow_id: "cyclic-parent"
edges: []
"#,
        )
        .unwrap();

        let mut map = HashMap::new();
        map.insert("auth-subflow".to_string(), login_flow);
        map.insert("cyclic-parent".to_string(), cyclic_flow.clone());

        let executor = FlowExecutor::new().with_resolver(Arc::new(MapResolver(map)));

        let parent_flow = parse_flow_yaml(&format!(
            r#"
schema_version: 1
id: parent-flow
name: "Parent Flow"
nodes:
  - id: auth
    type: subflow
    config:
      flow_id: "auth-subflow"
  - id: wait_step
    type: delay
    config:
      duration_ms: 5
  - id: me
    type: http_act
    config:
      method: GET
      url: "{base_url}/api/me"
      headers:
        Authorization: "Bearer {{{{nodes.auth.extract.token}}}}"
    assertions:
      - type: status_code
        expect: 200
edges:
  - from: auth
    source_port: pass
    to: wait_step
  - from: wait_step
    source_port: pass
    to: me
"#
        ))
        .unwrap();

        let res = executor
            .execute(&parent_flow, HashMap::new(), HashMap::new())
            .await
            .unwrap();
        assert_eq!(res.status, RunStatus::Passed);
        let trace_id = res.trace_id.as_deref().expect("trace_id should be generated");
        assert_eq!(trace_id.len(), 32);

        let me_headers = &res.nodes[2].output.as_ref().unwrap().request_headers;
        let tp = me_headers.get("traceparent").expect("traceparent injected");
        assert!(tp.starts_with(&format!("00-{trace_id}-")));
        assert_eq!(
            me_headers.get("x-veriknot-synthetic").map(String::as_str),
            Some("true")
        );

        // Cycle rejection on subflow
        let cyc_res = executor
            .execute(&cyclic_flow, HashMap::new(), HashMap::new())
            .await
            .unwrap();
        assert_eq!(cyc_res.status, RunStatus::Failed);
        assert!(cyc_res.nodes[0]
            .error
            .as_deref()
            .unwrap()
            .contains("cycle"));

        // 2. Browser CDP console_errors & failed_requests capture
        let cdp_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let cdp_addr = cdp_listener.local_addr().unwrap();
        tokio::spawn(async move {
            if let Ok((stream, _)) = cdp_listener.accept().await {
                if let Ok(mut ws) = tokio_tungstenite::accept_async(stream).await {
                    while let Some(Ok(WsMsg::Text(txt))) = ws.next().await {
                        let req: Value = serde_json::from_str(&txt).unwrap_or_default();
                        let id = req.get("id").and_then(|v| v.as_u64()).unwrap_or(0);
                        let method = req.get("method").and_then(|v| v.as_str()).unwrap_or("");
                        if method == "Page.navigate" {
                            // Emit console error and 500 network response before replying
                            let _ = ws
                                .send(WsMsg::Text(
                                    json!({
                                        "method": "Runtime.consoleAPICalled",
                                        "params": {
                                            "type": "error",
                                            "args": [{ "value": "Uncaught TypeError: boom" }]
                                        }
                                    })
                                    .to_string()
                                    .into(),
                                ))
                                .await;
                            let _ = ws
                                .send(WsMsg::Text(
                                    json!({
                                        "method": "Network.responseReceived",
                                        "params": {
                                            "response": {
                                                "status": 500,
                                                "url": "https://app.example.com/api/crash"
                                            }
                                        }
                                    })
                                    .to_string()
                                    .into(),
                                ))
                                .await;
                        }
                        let result = if method == "Runtime.evaluate" {
                            json!({ "result": { "value": "ok" } })
                        } else {
                            json!({})
                        };
                        let _ = ws
                            .send(WsMsg::Text(json!({ "id": id, "result": result }).to_string().into()))
                            .await;
                    }
                }
            }
        });

        let browser_flow = parse_flow_yaml(&format!(
            r#"
schema_version: 1
id: browser-diag
name: "Browser Diag"
nodes:
  - id: b1
    type: browser_act
    config:
      cdp_url: "ws://{cdp_addr}/devtools/page/1"
      url: "https://app.example.com"
      screenshot: never
      steps: []
edges: []
"#
        ))
        .unwrap();
        let b_res = executor
            .execute(&browser_flow, HashMap::new(), HashMap::new())
            .await
            .unwrap();
        let b_out = b_res.nodes[0].output.as_ref().unwrap();
        assert_eq!(b_out.console_errors, vec!["Uncaught TypeError: boom"]);
        assert_eq!(
            b_out.failed_requests,
            vec!["500 https://app.example.com/api/crash"]
        );
    }

    #[tokio::test]
    async fn teardown_runs_after_middle_failure_and_preserves_order() {
        let yaml = r#"
schema_version: 1
id: teardown-test
name: "Teardown Test"
nodes:
  - id: setup
    type: cli_act
    config:
      command: "echo"
      args: ["setup-ok"]
  - id: failing_act
    type: cli_act
    config:
      command: "sh"
      args: ["-c", "exit 1"]
    assertions:
      - type: exit_code
        expect: 0
  - id: after_fail
    type: cli_act
    config:
      command: "echo"
      args: ["should-skip"]
  - id: cleanup_1
    type: cli_act
    teardown: true
    config:
      command: "echo"
      args: ["cleanup-1"]
  - id: cleanup_2
    type: cli_act
    teardown: true
    config:
      command: "echo"
      args: ["cleanup-2"]
edges:
  - from: setup
    source_port: pass
    to: failing_act
  - from: failing_act
    source_port: pass
    to: after_fail
  - from: cleanup_1
    source_port: pass
    to: cleanup_2
"#;
        let flow = parse_flow_yaml(yaml).unwrap();
        let res = FlowExecutor::new()
            .execute(&flow, HashMap::new(), HashMap::new())
            .await
            .unwrap();

        assert_eq!(res.status, RunStatus::Failed);
        let by_id: HashMap<&str, &veriknot_core::NodeExecutionResult> = res
            .nodes
            .iter()
            .map(|n| (n.node_id.as_str(), n))
            .collect();

        assert_eq!(by_id["setup"].status, RunStatus::Passed);
        assert!(!by_id["setup"].teardown);
        assert_eq!(by_id["failing_act"].status, RunStatus::Failed);
        assert_eq!(by_id["after_fail"].status, RunStatus::Skipped);
        assert_eq!(by_id["cleanup_1"].status, RunStatus::Passed);
        assert!(by_id["cleanup_1"].teardown);
        assert_eq!(by_id["cleanup_2"].status, RunStatus::Passed);
        assert!(by_id["cleanup_2"].teardown);

        let ids_in_order: Vec<&str> = res.nodes.iter().map(|n| n.node_id.as_str()).collect();
        let idx1 = ids_in_order.iter().position(|id| *id == "cleanup_1").unwrap();
        let idx2 = ids_in_order.iter().position(|id| *id == "cleanup_2").unwrap();
        assert!(idx1 < idx2);
    }

    #[tokio::test]
    async fn interactive_partial_run_and_pinned_outputs_with_steps_interpolation() {
        let yaml = r#"
schema_version: 1
id: pin-partial-test
name: "Pin & Partial Run"
nodes:
  - id: step_a
    type: cli_act
    config:
      command: "sh"
      args: ["-c", "exit 1"]
  - id: step_b
    type: cli_act
    config:
      command: "echo"
      args: ["token={{steps.step_a.body.data.token}}"]
    assertions:
      - type: contains
        target: stdout
        expect: "token=pin-jwt-42"
  - id: step_c
    type: cli_act
    config:
      command: "echo"
      args: ["should-not-run"]
edges:
  - from: step_a
    source_port: pass
    to: step_b
  - from: step_b
    source_port: pass
    to: step_c
"#;
        let flow = parse_flow_yaml(yaml).unwrap();
        let mut pins = HashMap::new();
        pins.insert(
            "step_a".to_string(),
            veriknot_core::NodeOutput {
                status_code: Some(200),
                body: r#"{"data":{"token":"pin-jwt-42"}}"#.to_string(),
                ..Default::default()
            },
        );

        let res = FlowExecutor::new()
            .execute_interactive(&flow, HashMap::new(), HashMap::new(), &pins, Some("step_b"))
            .await
            .unwrap();

        assert_eq!(res.status, RunStatus::Passed);
        let by_id: HashMap<&str, &veriknot_core::NodeExecutionResult> = res
            .nodes
            .iter()
            .map(|n| (n.node_id.as_str(), n))
            .collect();
        assert_eq!(by_id["step_a"].status, RunStatus::Passed);
        assert_eq!(by_id["step_a"].attempts, 0);
        assert_eq!(by_id["step_b"].status, RunStatus::Passed);
        assert_eq!(by_id["step_c"].status, RunStatus::Skipped);
    }
}
