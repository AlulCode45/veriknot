pub mod assertions;
pub mod context;
pub mod dag;
pub mod extract;
pub mod import;
pub mod model;
pub mod templates;

pub use assertions::evaluate_assertion;
pub use context::{ExecutionContext, Redactor};
pub use dag::validate_and_sort;
pub use extract::{extract_values, resolve_jsonpath};
pub use import::{import_curl, import_har, import_openapi, import_postman};
pub use model::*;
pub use templates::{builtin_templates, find_template, FlowTemplate};

use regex::Regex;

/// Parse a `.veriknot.yaml` string into a `FlowSpec`.
pub fn parse_flow_yaml(yaml: &str) -> Result<FlowSpec, CoreError> {
    let flow: FlowSpec = serde_yaml::from_str(yaml)?;
    Ok(flow)
}

/// Validate flow schema version, ID, DAG topology, and regex syntax, returning topological node order.
pub fn validate_flow(flow: &FlowSpec) -> Result<Vec<String>, CoreError> {
    if flow.schema_version != 1 {
        return Err(CoreError::UnsupportedSchema(flow.schema_version));
    }
    if flow.id.trim().is_empty() {
        return Err(CoreError::EmptyFlowId);
    }

    for node in &flow.nodes {
        for rule in &node.assertions {
            if rule.kind == "regex" {
                let pat = rule
                    .pattern
                    .as_deref()
                    .or_else(|| rule.expect.as_ref().and_then(|v| v.as_str()))
                    .unwrap_or_default();
                if let Err(err) = Regex::new(pat) {
                    return Err(CoreError::InvalidRegex {
                        node_id: node.id.clone(),
                        error: err.to_string(),
                    });
                }
            }
        }
    }

    validate_and_sort(flow)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::collections::HashMap;

    #[test]
    fn tc001_dag_valid_and_cycle_rejection() {
        let valid_yaml = r#"
schema_version: 1
id: health-check
name: "API Health Check"
nodes:
  - id: arrange
    type: arrange
    aaa_role: arrange
  - id: login
    type: http_act
    aaa_role: act
  - id: verify
    type: assert
    aaa_role: assert
edges:
  - from: arrange
    to: login
  - from: login
    to: verify
"#;
        let flow = parse_flow_yaml(valid_yaml).unwrap();
        let order = validate_flow(&flow).unwrap();
        assert_eq!(order, vec!["arrange", "login", "verify"]);

        let cyclic_yaml = r#"
schema_version: 1
id: cyclic-flow
name: "Cyclic"
nodes:
  - id: a
    type: http_act
  - id: b
    type: http_act
edges:
  - from: a
    to: b
  - from: b
    to: a
"#;
        let cyclic_flow = parse_flow_yaml(cyclic_yaml).unwrap();
        let err = validate_flow(&cyclic_flow).unwrap_err();
        assert!(matches!(err, CoreError::CycleDetected(_)));
    }

    #[test]
    fn tc002_interpolation_and_secret_redaction() {
        let mut env = HashMap::new();
        env.insert("BASE_URL".into(), "https://api.example.com".into());
        let mut secrets = HashMap::new();
        secrets.insert("API_KEY".into(), "super-secret-token-999".into());

        let mut ctx = ExecutionContext::new(env, secrets);
        ctx.vars.insert("base_url".into(), "https://vars.example.com".into());
        let mut login_extract = HashMap::new();
        login_extract.insert("token".into(), "jwt-abc-123".into());
        ctx.extracted.insert("login".into(), login_extract);

        let rendered = ctx.interpolate_str("{{env.BASE_URL}}/me?key={{secret.API_KEY}}");
        assert_eq!(rendered, "https://api.example.com/me?key=super-secret-token-999");

        // Bare {{var}} fallback resolves vars -> env -> secrets
        assert_eq!(
            ctx.interpolate_str("{{base_url}}/health"),
            "https://vars.example.com/health"
        );
        assert_eq!(
            ctx.interpolate_str("{{BASE_URL}}/health"),
            "https://api.example.com/health"
        );

        let auth_hdr = ctx.interpolate_str("Bearer {{nodes.login.extract.token}}");
        assert_eq!(auth_hdr, "Bearer jwt-abc-123");

        let mut output = NodeOutput {
            status_code: Some(200),
            body: r#"{"echo":"super-secret-token-999"}"#.into(),
            request_url: Some(rendered),
            ..Default::default()
        };
        output
            .request_headers
            .insert("Authorization".into(), "Bearer jwt-abc-123".into());
        ctx.redact_output(&mut output);

        assert!(!output.body.contains("super-secret-token-999"));
        assert!(output.body.contains("[REDACTED]"));
        assert!(!output.request_url.as_deref().unwrap().contains("super-secret-token-999"));
        assert_eq!(output.request_headers.get("Authorization").unwrap(), "[REDACTED]");
    }

    #[test]
    fn tc003_assertion_evaluators_and_invalid_regex() {
        let mut headers = HashMap::new();
        headers.insert("Content-Type".into(), "application/json; charset=utf-8".into());
        let output = NodeOutput {
            status_code: Some(200),
            latency_ms: 120,
            headers,
            body: r#"{"data":{"id":42,"role":"admin"}}"#.into(),
            body_json: Some(json!({"data": {"id": 42, "role": "admin"}})),
            ..Default::default()
        };

        let rules = vec![
            AssertionRule {
                id: None,
                kind: "status_code".into(),
                target: None,
                operator: None,
                expect: Some(json!(200)),
                pattern: None,
                expr: None,
            },
            AssertionRule {
                id: None,
                kind: "latency_ms".into(),
                target: None,
                operator: Some("lt".into()),
                expect: Some(json!(500)),
                pattern: None,
                expr: None,
            },
            AssertionRule {
                id: None,
                kind: "contains".into(),
                target: Some("body".into()),
                operator: None,
                expect: Some(json!("admin")),
                pattern: None,
                expr: None,
            },
            AssertionRule {
                id: None,
                kind: "regex".into(),
                target: Some("body".into()),
                operator: None,
                expect: None,
                pattern: Some(r#""role"\s*:\s*"(admin|member)""#.into()),
                expr: None,
            },
            AssertionRule {
                id: None,
                kind: "jsonpath".into(),
                target: None,
                operator: Some("eq".into()),
                expect: Some(json!(42)),
                pattern: None,
                expr: Some("$.data.id".into()),
            },
            AssertionRule {
                id: None,
                kind: "header".into(),
                target: Some("header.content-type".into()),
                operator: Some("contains".into()),
                expect: Some(json!("application/json")),
                pattern: None,
                expr: None,
            },
        ];

        for rule in &rules {
            let outcome = evaluate_assertion(&output, rule);
            assert!(outcome.passed, "expected rule to pass: {:?}", outcome);
        }

        let bad_regex = AssertionRule {
            id: None,
            kind: "regex".into(),
            target: Some("body".into()),
            operator: None,
            expect: None,
            pattern: Some("[unclosed".into()),
            expr: None,
        };
        let bad_outcome = evaluate_assertion(&output, &bad_regex);
        assert!(!bad_outcome.passed);
        assert!(bad_outcome.message.contains("Invalid regex"));
    }

    #[test]
    fn tc009_exit_code_json_schema_rhai_and_cli_redaction() {
        let mut secrets = HashMap::new();
        secrets.insert("DB_PASS".into(), "secret-pg-123".into());
        let ctx = ExecutionContext::new(HashMap::new(), secrets);

        let mut cli_out = NodeOutput {
            exit_code: Some(0),
            stdout: Some(r#"{"ok":true,"count":3,"secret":"secret-pg-123"}"#.into()),
            stderr: Some("warning: using secret-pg-123".into()),
            body: r#"{"ok":true,"count":3,"secret":"secret-pg-123"}"#.into(),
            body_json: Some(json!({"ok": true, "count": 3})),
            latency_ms: 15,
            ..Default::default()
        };

        let exit_ok = evaluate_assertion(
            &cli_out,
            &AssertionRule {
                id: None,
                kind: "exit_code".into(),
                target: None,
                operator: None,
                expect: Some(json!(0)),
                pattern: None,
                expr: None,
            },
        );
        assert!(exit_ok.passed);

        let schema_ok = evaluate_assertion(
            &cli_out,
            &AssertionRule {
                id: None,
                kind: "json_schema".into(),
                target: None,
                operator: None,
                expect: Some(json!({
                    "type": "object",
                    "required": ["ok", "count"],
                    "properties": {
                        "ok": { "type": "boolean" },
                        "count": { "type": "integer", "minimum": 1 }
                    }
                })),
                pattern: None,
                expr: None,
            },
        );
        assert!(schema_ok.passed, "{:?}", schema_ok);

        let rhai_ok = evaluate_assertion(
            &cli_out,
            &AssertionRule {
                id: None,
                kind: "rhai".into(),
                target: None,
                operator: None,
                expect: None,
                pattern: None,
                expr: Some("exit_code == 0 && json.ok == true && json.count >= 3".into()),
            },
        );
        assert!(rhai_ok.passed, "{:?}", rhai_ok);

        let rhai_loop = evaluate_assertion(
            &cli_out,
            &AssertionRule {
                id: None,
                kind: "rhai".into(),
                target: None,
                operator: None,
                expect: None,
                pattern: None,
                expr: Some("loop { } true".into()),
            },
        );
        assert!(!rhai_loop.passed);
        assert!(rhai_loop.message.contains("Rhai evaluation error"));

        ctx.redact_output(&mut cli_out);
        assert!(!cli_out.stdout.as_deref().unwrap().contains("secret-pg-123"));
        assert!(!cli_out.stderr.as_deref().unwrap().contains("secret-pg-123"));
    }
}
