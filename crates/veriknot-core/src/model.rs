use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use thiserror::Error;

/// Core errors returned during DSL parsing, DAG validation, or execution.
#[derive(Debug, Error)]
pub enum CoreError {
    #[error("YAML parse error: {0}")]
    YamlParse(#[from] serde_yaml::Error),
    #[error("Unsupported schema_version {0} (expected 1)")]
    UnsupportedSchema(u32),
    #[error("Flow id cannot be empty")]
    EmptyFlowId,
    #[error("Duplicate node id: '{0}'")]
    DuplicateNodeId(String),
    #[error("Edge references unknown node '{0}'")]
    UnknownEdgeNode(String),
    #[error("Cycle detected involving nodes: {0:?}")]
    CycleDetected(Vec<String>),
    #[error("Invalid regex in node '{node_id}': {error}")]
    InvalidRegex { node_id: String, error: String },
    #[error("Import error: {0}")]
    ImportError(String),
}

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

/// Optional Cron schedule configuration.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ScheduleSpec {
    pub cron: String,
    #[serde(default = "default_timezone")]
    pub timezone: String,
    #[serde(default = "default_overlap_policy")]
    pub overlap_policy: String,
}

fn default_timezone() -> String {
    "UTC".to_string()
}

fn default_overlap_policy() -> String {
    "skip_if_running".to_string()
}

/// Retry configuration for flaky network or transient errors.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct RetryPolicy {
    #[serde(default)]
    pub max_retries: u32,
    #[serde(default = "default_backoff_ms")]
    pub backoff_ms: u64,
    #[serde(default = "default_backoff_multiplier")]
    pub backoff_multiplier: f64,
}

fn default_backoff_ms() -> u64 {
    1000
}

fn default_backoff_multiplier() -> f64 {
    2.0
}

impl Default for RetryPolicy {
    fn default() -> Self {
        Self {
            max_retries: 0,
            backoff_ms: default_backoff_ms(),
            backoff_multiplier: default_backoff_multiplier(),
        }
    }
}

/// Variable extraction rule attached to a node.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ExtractRule {
    #[serde(rename = "type")]
    pub kind: String,
    pub expr: String,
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
    #[serde(default)]
    pub expr: Option<String>,
}

fn is_false(b: &bool) -> bool {
    !*b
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
    #[serde(default, skip_serializing_if = "is_false")]
    pub teardown: bool,
    #[serde(default)]
    pub position: NodePosition,
    #[serde(default)]
    pub config: serde_json::Value,
    #[serde(default)]
    pub extract: HashMap<String, ExtractRule>,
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
    pub schedule: Option<ScheduleSpec>,
    #[serde(default)]
    pub retry_policy: Option<RetryPolicy>,
    #[serde(default)]
    pub nodes: Vec<NodeSpec>,
    #[serde(default)]
    pub edges: Vec<EdgeSpec>,
}

/// Execution status of a flow run or individual node.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum RunStatus {
    Passed,
    Failed,
    Skipped,
    Error,
}

/// Outcome of evaluating a single assertion rule.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct AssertionOutcome {
    pub rule_id: Option<String>,
    pub assertion_type: String,
    pub target: String,
    pub passed: bool,
    pub expected: String,
    pub actual: String,
    pub message: String,
}

/// Output produced by executing a single node.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct NodeOutput {
    pub status_code: Option<u16>,
    #[serde(default)]
    pub exit_code: Option<i32>,
    #[serde(default)]
    pub stdout: Option<String>,
    #[serde(default)]
    pub stderr: Option<String>,
    pub latency_ms: u64,
    #[serde(default)]
    pub headers: HashMap<String, String>,
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub body_json: Option<serde_json::Value>,
    #[serde(default)]
    pub truncated: bool,
    #[serde(default)]
    pub request_url: Option<String>,
    #[serde(default)]
    pub request_method: Option<String>,
    #[serde(default)]
    pub request_headers: HashMap<String, String>,
    #[serde(default)]
    pub extra: serde_json::Value,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub console_errors: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub failed_requests: Vec<String>,
}

/// Recorded execution result for a single node in a run.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NodeExecutionResult {
    pub node_id: String,
    pub node_type: String,
    pub status: RunStatus,
    #[serde(default, skip_serializing_if = "is_false")]
    pub teardown: bool,
    pub duration_ms: u64,
    pub attempts: u32,
    pub output: Option<NodeOutput>,
    pub extracted: HashMap<String, String>,
    pub assertions: Vec<AssertionOutcome>,
    pub error: Option<String>,
}

/// Aggregated result of a full flow run.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FlowRunResult {
    pub run_id: String,
    pub flow_id: String,
    pub status: RunStatus,
    pub duration_ms: u64,
    pub started_at: DateTime<Utc>,
    pub finished_at: DateTime<Utc>,
    pub nodes: Vec<NodeExecutionResult>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub trace_id: Option<String>,
}

/// Live execution event emitted during a flow run (e.g., over SSE).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum RunEvent {
    RunStarted {
        run_id: String,
        flow_id: String,
        total_nodes: usize,
        started_at: DateTime<Utc>,
    },
    NodeStarted {
        run_id: String,
        node_id: String,
        node_type: String,
        index: usize,
        total_nodes: usize,
    },
    NodeFinished {
        run_id: String,
        result: Box<NodeExecutionResult>,
    },
    RunFinished {
        result: FlowRunResult,
    },
}
