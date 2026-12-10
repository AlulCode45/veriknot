pub mod adapter;
pub mod cli;
pub mod executor;
pub mod graphql;
pub mod http;
pub mod ws;

pub use adapter::AdapterActRunner;
pub use cli::CliActRunner;
pub use executor::FlowExecutor;
pub use graphql::GraphqlActRunner;
pub use http::HttpActRunner;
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
}
