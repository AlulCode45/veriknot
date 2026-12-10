use serde::Serialize;

/// A curated starter `.veriknot.yaml` flow template bundled into VeriKnot.
#[derive(Debug, Clone, Serialize)]
pub struct FlowTemplate {
    pub id: &'static str,
    pub name: &'static str,
    pub category: &'static str,
    pub description: &'static str,
    pub tags: &'static [&'static str],
    pub dsl_yaml: &'static str,
}

const TEMPLATES: &[FlowTemplate] = &[
    FlowTemplate {
        id: "http",
        name: "HTTP Health & Regex Check",
        category: "HTTP / REST",
        description: "Arrange target URL, perform GET request, and assert status code, JSONPath, and latency.",
        tags: &["http", "rest", "health", "starter"],
        dsl_yaml: include_str!("../../../examples/http-health.veriknot.yaml"),
    },
    FlowTemplate {
        id: "auth-chain",
        name: "Auth & Profile REST Chain",
        category: "HTTP / REST",
        description: "Multi-step login -> extract token -> authenticated GET check with retry policy and latency SLA.",
        tags: &["http", "auth", "extract", "chain"],
        dsl_yaml: include_str!("../../../examples/auth-chain.veriknot.yaml"),
    },
    FlowTemplate {
        id: "cli",
        name: "CLI Command Health Check",
        category: "CLI",
        description: "Run a local CLI command and validate exit_code, JSON schema, and sandboxed Rhai rules.",
        tags: &["cli", "shell", "json-schema", "rhai"],
        dsl_yaml: include_str!("../../../examples/cli-health.veriknot.yaml"),
    },
    FlowTemplate {
        id: "adapter",
        name: "External Test Suite Adapter",
        category: "Adapters",
        description: "Execute Jest, Pytest, Vitest, Pest, or Go test suites and map cases to pass/fail ports.",
        tags: &["jest", "pytest", "go-test", "adapter"],
        dsl_yaml: include_str!("../../../examples/adapter-tests.veriknot.yaml"),
    },
    FlowTemplate {
        id: "graphql-ws",
        name: "GraphQL & WebSocket Smoke",
        category: "GraphQL & WS",
        description: "Query a GraphQL endpoint with variables and verify WebSocket echo payload and handshake.",
        tags: &["graphql", "websocket", "smoke"],
        dsl_yaml: include_str!("../../../examples/graphql-ws.veriknot.yaml"),
    },
    FlowTemplate {
        id: "browser",
        name: "Headless Browser E2E Check",
        category: "Browser E2E",
        description: "Launch headless Chromium via CDP, run UI steps, assert DOM text, and capture screenshot evidence.",
        tags: &["browser", "cdp", "e2e", "screenshot"],
        dsl_yaml: include_str!("../../../examples/browser-e2e.veriknot.yaml"),
    },
];

/// Return all built-in starter flow templates.
pub fn builtin_templates() -> &'static [FlowTemplate] {
    TEMPLATES
}

/// Find a built-in template by its ID (case-insensitive).
pub fn find_template(id: &str) -> Option<&'static FlowTemplate> {
    let needle = id.trim();
    TEMPLATES
        .iter()
        .find(|t| t.id.eq_ignore_ascii_case(needle))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{parse_flow_yaml, validate_flow};

    #[test]
    fn all_builtin_templates_parse_and_validate() {
        let templates = builtin_templates();
        assert_eq!(templates.len(), 6);
        for tpl in templates {
            let parsed = parse_flow_yaml(tpl.dsl_yaml)
                .unwrap_or_else(|e| panic!("Template '{}' failed to parse: {e}", tpl.id));
            let order = validate_flow(&parsed)
                .unwrap_or_else(|e| panic!("Template '{}' failed DAG validation: {e}", tpl.id));
            assert!(
                !order.is_empty(),
                "Template '{}' should have at least 1 node",
                tpl.id
            );
        }
        assert!(find_template("auth-chain").is_some());
        assert!(find_template("unknown").is_none());
    }
}
