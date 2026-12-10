use serde::{Deserialize, Serialize};
use std::collections::HashMap;

/// Role in the Hybrid Arrange-Act-Assert (AAA) pattern.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AaaRole {
    Arrange,
    Act,
    Assert,
    ArrangeAct,
    ActAssert,
}

/// 2D node coordinates for lossless GUI <-> YAML synchronization.
#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
pub struct NodePosition {
    pub x: f64,
    pub y: f64,
}

/// Single assertion rule attached to an Act or Assert node.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct AssertionRule {
    #[serde(default)]
    pub id: Option<String>,
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(default)]
    pub target: Option<String>,
    #[serde(default)]
    pub operator: Option<String>,
    #[serde(default)]
    pub expect: Option<serde_json::Value>,
    #[serde(default)]
    pub pattern: Option<String>,
}

/// A node inside a VeriKnot flow graph.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct NodeSpec {
    pub id: String,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(rename = "type")]
    pub node_type: String,
    #[serde(default)]
    pub aaa_role: Option<AaaRole>,
    #[serde(default)]
    pub position: NodePosition,
    #[serde(default)]
    pub config: serde_json::Value,
    #[serde(default)]
    pub extract: HashMap<String, serde_json::Value>,
    #[serde(default)]
    pub assertions: Vec<AssertionRule>,
}

/// Directed edge connecting two nodes in the DAG.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct EdgeSpec {
    #[serde(default)]
    pub id: Option<String>,
    pub from: String,
    #[serde(default = "default_source_port")]
    pub source_port: String,
    pub to: String,
}

fn default_source_port() -> String {
    "pass".to_string()
}

/// Top-level canonical `.veriknot.yaml` flow specification.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct FlowSpec {
    pub schema_version: u32,
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub nodes: Vec<NodeSpec>,
    #[serde(default)]
    pub edges: Vec<EdgeSpec>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_minimal_flow_yaml() {
        let yaml = r#"
schema_version: 1
id: health-check
name: "API Health Check"
nodes:
  - id: ping
    type: http_act
    aaa_role: act_assert
    position: { x: 100, y: 120 }
    config:
      method: GET
      url: "https://example.com/health"
    assertions:
      - type: status_code
        expect: 200
edges: []
"#;
        let flow: FlowSpec = serde_yaml::from_str(yaml).expect("valid flow yaml");
        assert_eq!(flow.schema_version, 1);
        assert_eq!(flow.id, "health-check");
        assert_eq!(flow.nodes.len(), 1);
        assert_eq!(flow.nodes[0].aaa_role, Some(AaaRole::ActAssert));
    }
}
