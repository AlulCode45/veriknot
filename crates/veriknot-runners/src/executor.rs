use crate::adapter::AdapterActRunner;
use crate::browser::BrowserActRunner;
use crate::cli::CliActRunner;
use crate::graphql::GraphqlActRunner;
use crate::http::HttpActRunner;
use crate::net::{DnsActRunner, TcpActRunner, TlsActRunner};
use crate::policy::NetworkPolicy;
use crate::ws::WsActRunner;
use crate::{FlowResolver, NodeRunner};
use anyhow::Result;
use chrono::Utc;
use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::mpsc::UnboundedSender;
use uuid::Uuid;
use veriknot_core::{
    evaluate_assertion, extract_values, validate_flow, AssertionOutcome, ExecutionContext,
    FlowRunResult, FlowSpec, NodeExecutionResult, NodeOutput, NodeSpec, RetryPolicy, RunEvent,
    RunStatus,
};

/// Orchestrates execution of a `FlowSpec` DAG using registered `NodeRunner`s.
pub struct FlowExecutor {
    http_runner: HttpActRunner,
    cli_runner: CliActRunner,
    adapter_runner: AdapterActRunner,
    graphql_runner: GraphqlActRunner,
    ws_runner: WsActRunner,
    browser_runner: BrowserActRunner,
    tcp_runner: TcpActRunner,
    dns_runner: DnsActRunner,
    tls_runner: TlsActRunner,
    allow_cli_runner: bool,
    policy: NetworkPolicy,
    resolver: Option<Arc<dyn FlowResolver>>,
}

impl Default for FlowExecutor {
    fn default() -> Self {
        Self::new()
    }
}

impl FlowExecutor {
    pub fn new() -> Self {
        Self::with_cli_runner(true)
    }

    pub fn with_cli_runner(allow_cli_runner: bool) -> Self {
        Self::with_policy(allow_cli_runner, NetworkPolicy::default())
    }

    /// Build an executor with an explicit CLI-runner switch and outbound network policy.
    pub fn with_policy(allow_cli_runner: bool, policy: NetworkPolicy) -> Self {
        Self {
            http_runner: HttpActRunner::new(),
            cli_runner: CliActRunner::new(),
            adapter_runner: AdapterActRunner::new(),
            graphql_runner: GraphqlActRunner::new(),
            ws_runner: WsActRunner::new(),
            browser_runner: BrowserActRunner::new(),
            tcp_runner: TcpActRunner::new(),
            dns_runner: DnsActRunner::new(),
            tls_runner: TlsActRunner::new(),
            allow_cli_runner,
            policy,
            resolver: None,
        }
    }

    /// Attach a `FlowResolver` so `subflow` nodes can resolve and execute referenced flows.
    pub fn with_resolver(mut self, resolver: Arc<dyn FlowResolver>) -> Self {
        self.resolver = Some(resolver);
        self
    }

    /// Reject nodes whose target URLs violate the outbound network policy.
    async fn enforce_network_policy(&self, node: &NodeSpec, ctx: &ExecutionContext) -> Result<()> {
        if !self.policy.is_enforced() {
            return Ok(());
        }
        let mut urls: Vec<String> = Vec::new();
        let cfg_url = node.config.get("url").and_then(|v| v.as_str());
        match node.node_type.as_str() {
            "http_act" | "graphql_act" | "ws_act" => {
                if let Some(u) = cfg_url {
                    urls.push(ctx.interpolate_str(u));
                }
            }
            "tcp_act" | "tls_act" => {
                if let Some(host) = node.config.get("host").and_then(|v| v.as_str()) {
                    let h = ctx.interpolate_str(host.trim());
                    let default_port = if node.node_type == "tls_act" { 443 } else { 80 };
                    let port = node
                        .config
                        .get("port")
                        .and_then(|v| v.as_u64())
                        .unwrap_or(default_port);
                    if !h.is_empty() {
                        urls.push(format!("tcp://{h}:{port}"));
                    }
                }
            }
            "browser_act" => {
                if let Some(u) = cfg_url {
                    urls.push(ctx.interpolate_str(u));
                }
                if let Some(steps) = node.config.get("steps").and_then(|v| v.as_array()) {
                    for step in steps {
                        let is_goto = step
                            .get("action")
                            .and_then(|a| a.as_str())
                            .is_some_and(|a| a.eq_ignore_ascii_case("goto"));
                        if let Some(u) = step.get("url").and_then(|u| u.as_str()) {
                            if is_goto && !u.is_empty() {
                                urls.push(ctx.interpolate_str(u));
                            }
                        }
                    }
                }
            }
            _ => {}
        }
        for u in urls.into_iter().filter(|u| !u.is_empty()) {
            self.policy.check_url(&u).await?;
        }
        Ok(())
    }

    pub async fn execute(
        &self,
        flow: &FlowSpec,
        env: HashMap<String, String>,
        secrets: HashMap<String, String>,
    ) -> Result<FlowRunResult> {
        self.execute_with_events(flow, env, secrets, None).await
    }

    /// Execute a single node in isolation, seeding context from `arrange` nodes,
    /// optional `seed_vars`, and upstream `seed_results` (e.g. from the latest run).
    pub async fn execute_single_node(
        &self,
        flow: &FlowSpec,
        node_id: &str,
        env: HashMap<String, String>,
        secrets: HashMap<String, String>,
        seed_vars: HashMap<String, String>,
        seed_results: &[NodeExecutionResult],
    ) -> Result<NodeExecutionResult> {
        let node = flow
            .nodes
            .iter()
            .find(|n| n.id == node_id)
            .ok_or_else(|| anyhow::anyhow!("Node '{node_id}' not found in flow '{}'", flow.id))?;

        let mut ctx = ExecutionContext::new(env, secrets);
        ctx.trace_id = Some(Uuid::new_v4().simple().to_string());
        ctx.flow_id = Some(flow.id.clone());
        for n in &flow.nodes {
            if n.node_type == "arrange" {
                if let Some(vars) = n.config.get("vars").and_then(|v| v.as_object()) {
                    for (k, v) in vars {
                        if let Some(s) = v.as_str() {
                            ctx.vars.insert(k.clone(), ctx.interpolate_str(s));
                        } else {
                            ctx.vars.insert(k.clone(), v.to_string());
                        }
                    }
                }
            }
        }
        ctx.vars.extend(seed_vars);

        for prev in seed_results {
            if prev.node_id == node_id {
                continue;
            }
            if let Some(ref out) = prev.output {
                ctx.node_outputs.insert(prev.node_id.clone(), out.clone());
                ctx.last_node_id = Some(prev.node_id.clone());
            }
            if !prev.extracted.is_empty() {
                ctx.extracted
                    .insert(prev.node_id.clone(), prev.extracted.clone());
            }
        }

        let retry_policy = flow.retry_policy.clone().unwrap_or_default();
        let visited = HashSet::from([flow.id.clone()]);
        Ok(self
            .execute_node_with_retry(node, &mut ctx, &retry_policy, 0, &visited)
            .await)
    }

    pub async fn execute_with_events(
        &self,
        flow: &FlowSpec,
        env: HashMap<String, String>,
        secrets: HashMap<String, String>,
        tx: Option<UnboundedSender<RunEvent>>,
    ) -> Result<FlowRunResult> {
        let mut visited = HashSet::new();
        visited.insert(flow.id.clone());
        let empty_pins = HashMap::new();
        self.execute_with_events_inner(
            flow,
            env,
            secrets,
            HashMap::new(),
            None,
            tx,
            0,
            visited,
            &empty_pins,
            None,
        )
        .await
    }

    /// Execute an interactive editor run supporting pinned upstream outputs and partial sub-DAG execution up to `up_to_node`.
    pub async fn execute_interactive(
        &self,
        flow: &FlowSpec,
        env: HashMap<String, String>,
        secrets: HashMap<String, String>,
        pinned_outputs: &HashMap<String, NodeOutput>,
        up_to_node: Option<&str>,
    ) -> Result<FlowRunResult> {
        let mut visited = HashSet::new();
        visited.insert(flow.id.clone());
        self.execute_with_events_inner(
            flow,
            env,
            secrets,
            HashMap::new(),
            None,
            None,
            0,
            visited,
            pinned_outputs,
            up_to_node,
        )
        .await
    }

    #[allow(clippy::too_many_arguments)]
    async fn execute_with_events_inner(
        &self,
        flow: &FlowSpec,
        env: HashMap<String, String>,
        secrets: HashMap<String, String>,
        seed_vars: HashMap<String, String>,
        parent_trace_id: Option<String>,
        tx: Option<UnboundedSender<RunEvent>>,
        depth: u8,
        visited: HashSet<String>,
        pinned_outputs: &HashMap<String, NodeOutput>,
        up_to_node: Option<&str>,
    ) -> Result<FlowRunResult> {
        let order = validate_flow(flow)?;
        let run_id = Uuid::new_v4().to_string();
        let trace_id = parent_trace_id.unwrap_or_else(|| Uuid::new_v4().simple().to_string());
        let started_at = Utc::now();
        let run_start = Instant::now();
        let total_nodes = order.len();

        if let Some(sender) = &tx {
            let _ = sender.send(RunEvent::RunStarted {
                run_id: run_id.clone(),
                flow_id: flow.id.clone(),
                total_nodes,
                started_at,
            });
        }

        let node_map: HashMap<&str, &NodeSpec> =
            flow.nodes.iter().map(|n| (n.id.as_str(), n)).collect();
        let mut incoming_edges: HashMap<&str, Vec<(&str, &str)>> = HashMap::new();
        for edge in &flow.edges {
            incoming_edges
                .entry(edge.to.as_str())
                .or_default()
                .push((edge.from.as_str(), edge.source_port.as_str()));
        }

        let allowed_nodes: Option<HashSet<String>> = if let Some(target_id) = up_to_node {
            if !node_map.contains_key(target_id) {
                anyhow::bail!("Node '{target_id}' not found in flow '{}'", flow.id);
            }
            let mut ancestors = HashSet::new();
            let mut stack = vec![target_id];
            while let Some(cur) = stack.pop() {
                if ancestors.insert(cur.to_string()) {
                    if let Some(preds) = incoming_edges.get(cur) {
                        for (from, _) in preds {
                            stack.push(*from);
                        }
                    }
                }
            }
            Some(ancestors)
        } else {
            None
        };

        let retry_policy = flow.retry_policy.clone().unwrap_or_default();
        let mut ctx = ExecutionContext::new(env, secrets);
        ctx.vars.extend(seed_vars);
        ctx.trace_id = Some(trace_id.clone());
        ctx.flow_id = Some(flow.id.clone());
        let mut node_results: Vec<NodeExecutionResult> = Vec::with_capacity(order.len());
        let mut node_statuses: HashMap<String, RunStatus> = HashMap::new();
        let mut active_ports: HashSet<(String, String)> = HashSet::new();
        let mut any_failed = false;

        for (index, node_id) in order.iter().enumerate() {
            let node = node_map[node_id.as_str()];
            let in_partial_scope = allowed_nodes
                .as_ref()
                .map(|set| set.contains(node_id))
                .unwrap_or(true);
            let reachable = if !in_partial_scope {
                false
            } else if node.teardown {
                true
            } else {
                match incoming_edges.get(node_id.as_str()) {
                    None => true,
                    Some(preds) if preds.is_empty() => true,
                    Some(preds) => preds.iter().any(|(from, port)| {
                        active_ports.contains(&((*from).to_string(), (*port).to_string()))
                    }),
                }
            };

            if !reachable {
                node_statuses.insert(node_id.clone(), RunStatus::Skipped);
                let res = NodeExecutionResult {
                    node_id: node_id.clone(),
                    node_type: node.node_type.clone(),
                    status: RunStatus::Skipped,
                    duration_ms: 0,
                    teardown: false,
                    attempts: 0,
                    output: None,
                    extracted: HashMap::new(),
                    assertions: Vec::new(),
                    error: None,
                };
                if let Some(sender) = &tx {
                    let _ = sender.send(RunEvent::NodeFinished {
                        run_id: run_id.clone(),
                        result: Box::new(res.clone()),
                    });
                }
                node_results.push(res);
                continue;
            }

            if let Some(sender) = &tx {
                let _ = sender.send(RunEvent::NodeStarted {
                    run_id: run_id.clone(),
                    node_id: node_id.clone(),
                    node_type: node.node_type.clone(),
                    index,
                    total_nodes,
                });
            }

            let res = if let Some(pinned) = pinned_outputs.get(node_id) {
                let mut out = pinned.clone();
                if out.body_json.is_none() && !out.body.trim().is_empty() {
                    out.body_json = serde_json::from_str(&out.body).ok();
                }
                let extracted = veriknot_core::extract_values(&out, &node.extract);
                ctx.node_outputs.insert(node.id.clone(), out.clone());
                ctx.extracted.insert(node.id.clone(), extracted.clone());
                ctx.last_node_id = Some(node.id.clone());
                ctx.redact_output(&mut out);
                NodeExecutionResult {
                    node_id: node_id.clone(),
                    node_type: node.node_type.clone(),
                    status: RunStatus::Passed,
                    teardown: node.teardown,
                    duration_ms: 0,
                    attempts: 0,
                    output: Some(out),
                    extracted,
                    assertions: Vec::new(),
                    error: None,
                }
            } else {
                self.execute_node_with_retry(node, &mut ctx, &retry_policy, depth, &visited)
                    .await
            };
            let status = res.status;
            if status == RunStatus::Failed || status == RunStatus::Error {
                any_failed = true;
            }

            node_statuses.insert(node_id.clone(), status);
            match status {
                RunStatus::Passed => {
                    active_ports.insert((node_id.clone(), "pass".to_string()));
                    active_ports.insert((node_id.clone(), "always".to_string()));
                }
                RunStatus::Failed | RunStatus::Error => {
                    active_ports.insert((node_id.clone(), "fail".to_string()));
                    active_ports.insert((node_id.clone(), "always".to_string()));
                }
                RunStatus::Skipped => {}
            }

            if let Some(sender) = &tx {
                let _ = sender.send(RunEvent::NodeFinished {
                    run_id: run_id.clone(),
                    result: Box::new(res.clone()),
                });
            }
            node_results.push(res);
        }

        let finished_at = Utc::now();
        let duration_ms = run_start.elapsed().as_millis() as u64;
        let flow_status = if any_failed {
            RunStatus::Failed
        } else {
            RunStatus::Passed
        };

        let result = FlowRunResult {
            run_id,
            flow_id: flow.id.clone(),
            status: flow_status,
            duration_ms,
            started_at,
            finished_at,
            nodes: node_results,
            trace_id: Some(trace_id),
        };
        if let Some(sender) = &tx {
            let _ = sender.send(RunEvent::RunFinished {
                result: result.clone(),
            });
        }
        Ok(result)
    }

    async fn execute_node_with_retry(
        &self,
        node: &NodeSpec,
        ctx: &mut ExecutionContext,
        retry: &RetryPolicy,
        depth: u8,
        visited: &HashSet<String>,
    ) -> NodeExecutionResult {
        let max_attempts = retry.max_retries.saturating_add(1);
        let mut last_result = None;

        for attempt in 1..=max_attempts {
            let mut result = self
                .execute_single_attempt(node, ctx, attempt, depth, visited)
                .await;
            let passed = result.status == RunStatus::Passed;
            if passed || attempt == max_attempts {
                if let Some(ref mut out) = result.output {
                    ctx.node_outputs.insert(node.id.clone(), out.clone());
                    ctx.extracted
                        .insert(node.id.clone(), result.extracted.clone());
                    ctx.last_node_id = Some(node.id.clone());
                    ctx.redact_output(out);
                }
                last_result = Some(result);
                break;
            }

            let delay_f = (retry.backoff_ms as f64)
                * retry.backoff_multiplier.powi((attempt - 1) as i32);
            let delay_ms = delay_f.max(0.0) as u64;
            tokio::time::sleep(Duration::from_millis(delay_ms)).await;
            last_result = Some(result);
        }

        let mut final_res = last_result.expect("at least one attempt executed");
        final_res.teardown = node.teardown;
        final_res
    }

    async fn execute_single_attempt(
        &self,
        node: &NodeSpec,
        ctx: &mut ExecutionContext,
        attempt: u32,
        depth: u8,
        visited: &HashSet<String>,
    ) -> NodeExecutionResult {
        let start = Instant::now();

        if let Err(err) = self.enforce_network_policy(node, ctx).await {
            return NodeExecutionResult {
                node_id: node.id.clone(),
                node_type: node.node_type.clone(),
                status: RunStatus::Error,
                duration_ms: start.elapsed().as_millis() as u64,
                teardown: false,
                attempts: attempt,
                output: None,
                extracted: HashMap::new(),
                assertions: Vec::new(),
                error: Some(ctx.redact_str(&err.to_string())),
            };
        }

        // Redirect targets are not re-validated, so redirects are disabled while the policy is on.
        let patched;
        let node = if self.policy.is_enforced() && node.node_type == "http_act" {
            let mut copy = node.clone();
            if let Some(obj) = copy.config.as_object_mut() {
                obj.insert("follow_redirects".to_string(), serde_json::Value::Bool(false));
            }
            patched = copy;
            &patched
        } else {
            node
        };

        match node.node_type.as_str() {
            "arrange" => {
                if let Some(vars) = node.config.get("vars").and_then(|v| v.as_object()) {
                    for (k, v) in vars {
                        if let Some(s) = v.as_str() {
                            ctx.vars.insert(k.clone(), ctx.interpolate_str(s));
                        } else {
                            ctx.vars.insert(k.clone(), v.to_string());
                        }
                    }
                }
                NodeExecutionResult {
                    node_id: node.id.clone(),
                    node_type: node.node_type.clone(),
                    status: RunStatus::Passed,
                    duration_ms: start.elapsed().as_millis() as u64,
                    teardown: false,
                    attempts: attempt,
                    output: Some(NodeOutput::default()),
                    extracted: HashMap::new(),
                    assertions: Vec::new(),
                    error: None,
                }
            }
            "delay" => {
                let raw_ms = node
                    .config
                    .get("duration_ms")
                    .and_then(|v| {
                        v.as_u64()
                            .or_else(|| v.as_str().and_then(|s| ctx.interpolate_str(s).trim().parse().ok()))
                    })
                    .unwrap_or(1000)
                    .min(300_000);
                tokio::time::sleep(Duration::from_millis(raw_ms)).await;
                let latency_ms = start.elapsed().as_millis() as u64;
                NodeExecutionResult {
                    node_id: node.id.clone(),
                    node_type: node.node_type.clone(),
                    status: RunStatus::Passed,
                    duration_ms: latency_ms,
                    teardown: false,
                    attempts: attempt,
                    output: Some(NodeOutput {
                        latency_ms,
                        body: format!("Delayed {raw_ms}ms"),
                        ..Default::default()
                    }),
                    extracted: HashMap::new(),
                    assertions: Vec::new(),
                    error: None,
                }
            }
            "subflow" => {
                const MAX_SUBFLOW_DEPTH: u8 = 5;
                let raw_flow_id = node
                    .config
                    .get("flow_id")
                    .and_then(|v| v.as_str())
                    .map(|s| ctx.interpolate_str(s.trim()))
                    .unwrap_or_default();
                if raw_flow_id.is_empty() {
                    return NodeExecutionResult {
                        node_id: node.id.clone(),
                        node_type: node.node_type.clone(),
                        status: RunStatus::Error,
                        duration_ms: start.elapsed().as_millis() as u64,
                        teardown: false,
                        attempts: attempt,
                        output: None,
                        extracted: HashMap::new(),
                        assertions: Vec::new(),
                        error: Some("subflow node requires config.flow_id".into()),
                    };
                }
                if depth >= MAX_SUBFLOW_DEPTH {
                    return NodeExecutionResult {
                        node_id: node.id.clone(),
                        node_type: node.node_type.clone(),
                        status: RunStatus::Error,
                        duration_ms: start.elapsed().as_millis() as u64,
                        teardown: false,
                        attempts: attempt,
                        output: None,
                        extracted: HashMap::new(),
                        assertions: Vec::new(),
                        error: Some(format!(
                            "Subflow recursion limit ({MAX_SUBFLOW_DEPTH}) exceeded calling '{raw_flow_id}'"
                        )),
                    };
                }
                if visited.contains(&raw_flow_id) {
                    return NodeExecutionResult {
                        node_id: node.id.clone(),
                        node_type: node.node_type.clone(),
                        status: RunStatus::Error,
                        duration_ms: start.elapsed().as_millis() as u64,
                        teardown: false,
                        attempts: attempt,
                        output: None,
                        extracted: HashMap::new(),
                        assertions: Vec::new(),
                        error: Some(format!("Subflow cycle detected referencing '{raw_flow_id}'")),
                    };
                }
                let Some(ref resolver) = self.resolver else {
                    return NodeExecutionResult {
                        node_id: node.id.clone(),
                        node_type: node.node_type.clone(),
                        status: RunStatus::Error,
                        duration_ms: start.elapsed().as_millis() as u64,
                        teardown: false,
                        attempts: attempt,
                        output: None,
                        extracted: HashMap::new(),
                        assertions: Vec::new(),
                        error: Some("Subflow resolver is not configured on this executor".into()),
                    };
                };
                let child_flow = match resolver.resolve_flow(&raw_flow_id).await {
                    Ok(Some(f)) => f,
                    Ok(None) => {
                        return NodeExecutionResult {
                            node_id: node.id.clone(),
                            node_type: node.node_type.clone(),
                            status: RunStatus::Error,
                            duration_ms: start.elapsed().as_millis() as u64,
                            teardown: false,
                            attempts: attempt,
                            output: None,
                            extracted: HashMap::new(),
                            assertions: Vec::new(),
                            error: Some(format!("Referenced subflow '{raw_flow_id}' not found")),
                        };
                    }
                    Err(e) => {
                        return NodeExecutionResult {
                            node_id: node.id.clone(),
                            node_type: node.node_type.clone(),
                            status: RunStatus::Error,
                            duration_ms: start.elapsed().as_millis() as u64,
                            teardown: false,
                            attempts: attempt,
                            output: None,
                            extracted: HashMap::new(),
                            assertions: Vec::new(),
                            error: Some(ctx.redact_str(&e.to_string())),
                        };
                    }
                };

                let mut child_vars = ctx.vars.clone();
                if let Some(vars_obj) = node.config.get("vars").and_then(|v| v.as_object()) {
                    for (k, v) in vars_obj {
                        if let Some(s) = v.as_str() {
                            child_vars.insert(k.clone(), ctx.interpolate_str(s));
                        } else {
                            child_vars.insert(k.clone(), v.to_string());
                        }
                    }
                }
                let mut next_visited = visited.clone();
                next_visited.insert(raw_flow_id.clone());

                let empty_pins = HashMap::new();
                match Box::pin(self.execute_with_events_inner(
                    &child_flow,
                    ctx.env.clone(),
                    ctx.secrets.clone(),
                    child_vars,
                    ctx.trace_id.clone(),
                    None,
                    depth + 1,
                    next_visited,
                    &empty_pins,
                    None,
                ))
                .await
                {
                    Ok(child_res) => {
                        let mut extracted = HashMap::new();
                        for cn in &child_res.nodes {
                            for (k, v) in &cn.extracted {
                                extracted.insert(format!("{}.{k}", cn.node_id), v.clone());
                                extracted.entry(k.clone()).or_insert_with(|| v.clone());
                            }
                        }
                        let summary_json = serde_json::json!({
                            "flow_id": child_res.flow_id,
                            "run_id": child_res.run_id,
                            "status": child_res.status,
                            "duration_ms": child_res.duration_ms,
                            "nodes_count": child_res.nodes.len(),
                        });
                        let output = NodeOutput {
                            status_code: Some(if child_res.status == RunStatus::Passed {
                                200
                            } else {
                                500
                            }),
                            latency_ms: child_res.duration_ms,
                            body: serde_json::to_string_pretty(&summary_json).unwrap_or_default(),
                            body_json: Some(summary_json),
                            ..Default::default()
                        };
                        let assertions: Vec<AssertionOutcome> = node
                            .assertions
                            .iter()
                            .map(|r| evaluate_assertion(&output, r))
                            .collect();
                        let assertions_ok = assertions.iter().all(|a| a.passed);
                        let passed = child_res.status == RunStatus::Passed && assertions_ok;
                        NodeExecutionResult {
                            node_id: node.id.clone(),
                            node_type: node.node_type.clone(),
                            status: if passed {
                                RunStatus::Passed
                            } else {
                                RunStatus::Failed
                            },
                            duration_ms: start.elapsed().as_millis() as u64,
                            teardown: false,
                            attempts: attempt,
                            output: Some(output),
                            extracted,
                            assertions,
                            error: if child_res.status == RunStatus::Passed {
                                None
                            } else {
                                Some(format!("Subflow '{raw_flow_id}' did not pass"))
                            },
                        }
                    }
                    Err(err) => NodeExecutionResult {
                        node_id: node.id.clone(),
                        node_type: node.node_type.clone(),
                        status: RunStatus::Error,
                        duration_ms: start.elapsed().as_millis() as u64,
                        teardown: false,
                        attempts: attempt,
                        output: None,
                        extracted: HashMap::new(),
                        assertions: Vec::new(),
                        error: Some(ctx.redact_str(&err.to_string())),
                    },
                }
            }
            "assert" => {
                let target_node_id = node
                    .config
                    .get("target_node")
                    .and_then(|v| v.as_str())
                    .map(String::from)
                    .or_else(|| ctx.last_node_id.clone());

                let Some(target_output) = target_node_id
                    .as_deref()
                    .and_then(|id| ctx.node_outputs.get(id))
                    .cloned()
                else {
                    return NodeExecutionResult {
                        node_id: node.id.clone(),
                        node_type: node.node_type.clone(),
                        status: RunStatus::Error,
                        duration_ms: start.elapsed().as_millis() as u64,
                        teardown: false,
                        attempts: attempt,
                        output: None,
                        extracted: HashMap::new(),
                        assertions: Vec::new(),
                        error: Some("No upstream node output available for assert node".into()),
                    };
                };

                let assertions: Vec<AssertionOutcome> = node
                    .assertions
                    .iter()
                    .map(|r| evaluate_assertion(&target_output, r))
                    .collect();
                let all_passed = assertions.iter().all(|a| a.passed);

                NodeExecutionResult {
                    node_id: node.id.clone(),
                    node_type: node.node_type.clone(),
                    status: if all_passed {
                        RunStatus::Passed
                    } else {
                        RunStatus::Failed
                    },
                    duration_ms: start.elapsed().as_millis() as u64,
                    teardown: false,
                    attempts: attempt,
                    output: None,
                    extracted: HashMap::new(),
                    assertions,
                    error: None,
                }
            }
            "http_act" => {
                let res = self.http_runner.execute(node, ctx).await;
                self.finish_runner_attempt(node, attempt, start, res)
            }
            "graphql_act" => match self.graphql_runner.execute_graphql(node, ctx).await {
                Ok((output, mut gql_outcomes)) => {
                    for o in &mut gql_outcomes {
                        o.message = ctx.redact_str(&o.message);
                        o.actual = ctx.redact_str(&o.actual);
                    }
                    let extra_assertions: Vec<AssertionOutcome> = node
                        .assertions
                        .iter()
                        .map(|r| evaluate_assertion(&output, r))
                        .collect();
                    gql_outcomes.extend(extra_assertions);

                    let extracted = extract_values(&output, &node.extract);
                    let all_passed = gql_outcomes.iter().all(|a| a.passed);
                    NodeExecutionResult {
                        node_id: node.id.clone(),
                        node_type: node.node_type.clone(),
                        status: if all_passed {
                            RunStatus::Passed
                        } else {
                            RunStatus::Failed
                        },
                        duration_ms: output.latency_ms,
                        teardown: false,
                        attempts: attempt,
                        output: Some(output),
                        extracted,
                        assertions: gql_outcomes,
                        error: None,
                    }
                }
                Err(err) => NodeExecutionResult {
                    node_id: node.id.clone(),
                    node_type: node.node_type.clone(),
                    status: RunStatus::Error,
                    duration_ms: start.elapsed().as_millis() as u64,
                    teardown: false,
                    attempts: attempt,
                    output: None,
                    extracted: HashMap::new(),
                    assertions: Vec::new(),
                    error: Some(ctx.redact_str(&err.to_string())),
                },
            },
            "ws_act" => {
                let res = self.ws_runner.execute(node, ctx).await;
                self.finish_runner_attempt(node, attempt, start, res)
            }
            "tcp_act" => {
                let res = self.tcp_runner.execute(node, ctx).await;
                self.finish_runner_attempt(node, attempt, start, res)
            }
            "dns_act" => {
                let res = self.dns_runner.execute_dns(node, ctx).await;
                self.finish_runner_with_outcomes(node, ctx, attempt, start, res)
            }
            "tls_act" => {
                let res = self.tls_runner.execute_tls(node, ctx).await;
                self.finish_runner_with_outcomes(node, ctx, attempt, start, res)
            }
            "browser_act" => {
                match self
                    .browser_runner
                    .execute_browser(node, ctx, self.allow_cli_runner)
                    .await
                {
                    Ok((output, mut browser_outcomes)) => {
                        for o in &mut browser_outcomes {
                            o.message = ctx.redact_str(&o.message);
                            o.actual = ctx.redact_str(&o.actual);
                        }
                        let extra_assertions: Vec<AssertionOutcome> = node
                            .assertions
                            .iter()
                            .map(|r| evaluate_assertion(&output, r))
                            .collect();
                        browser_outcomes.extend(extra_assertions);

                        let extracted = extract_values(&output, &node.extract);
                        let all_passed = browser_outcomes.iter().all(|a| a.passed);
                        NodeExecutionResult {
                            node_id: node.id.clone(),
                            node_type: node.node_type.clone(),
                            status: if all_passed {
                                RunStatus::Passed
                            } else {
                                RunStatus::Failed
                            },
                            duration_ms: output.latency_ms,
                            teardown: false,
                            attempts: attempt,
                            output: Some(output),
                            extracted,
                            assertions: browser_outcomes,
                            error: None,
                        }
                    }
                    Err(err) => NodeExecutionResult {
                        node_id: node.id.clone(),
                        node_type: node.node_type.clone(),
                        status: RunStatus::Error,
                        duration_ms: start.elapsed().as_millis() as u64,
                        teardown: false,
                        attempts: attempt,
                        output: None,
                        extracted: HashMap::new(),
                        assertions: Vec::new(),
                        error: Some(ctx.redact_str(&err.to_string())),
                    },
                }
            }
            "cli_act" => {
                if !self.allow_cli_runner {
                    return NodeExecutionResult {
                        node_id: node.id.clone(),
                        node_type: node.node_type.clone(),
                        status: RunStatus::Error,
                        duration_ms: start.elapsed().as_millis() as u64,
                        teardown: false,
                        attempts: attempt,
                        output: None,
                        extracted: HashMap::new(),
                        assertions: Vec::new(),
                        error: Some(
                            "CLI command runner is disabled by server policy (--disable-cli-runner)"
                                .into(),
                        ),
                    };
                }
                let res = self.cli_runner.execute(node, ctx).await;
                self.finish_runner_attempt(node, attempt, start, res)
            }
            "adapter_act" => {
                if !self.allow_cli_runner {
                    return NodeExecutionResult {
                        node_id: node.id.clone(),
                        node_type: node.node_type.clone(),
                        status: RunStatus::Error,
                        duration_ms: start.elapsed().as_millis() as u64,
                        teardown: false,
                        attempts: attempt,
                        output: None,
                        extracted: HashMap::new(),
                        assertions: Vec::new(),
                        error: Some(
                            "Test adapter runner is disabled by server policy (--disable-cli-runner)"
                                .into(),
                        ),
                    };
                }
                match self.adapter_runner.execute_adapter(node, ctx).await {
                    Ok((output, mut adapter_outcomes)) => {
                        for o in &mut adapter_outcomes {
                            o.message = ctx.redact_str(&o.message);
                            o.actual = ctx.redact_str(&o.actual);
                        }
                        let extra_assertions: Vec<AssertionOutcome> = node
                            .assertions
                            .iter()
                            .map(|r| evaluate_assertion(&output, r))
                            .collect();
                        adapter_outcomes.extend(extra_assertions);

                        let extracted = extract_values(&output, &node.extract);
                        let all_passed = output.exit_code == Some(0)
                            && adapter_outcomes.iter().all(|a| a.passed);

                        NodeExecutionResult {
                            node_id: node.id.clone(),
                            node_type: node.node_type.clone(),
                            status: if all_passed {
                                RunStatus::Passed
                            } else {
                                RunStatus::Failed
                            },
                            duration_ms: output.latency_ms,
                            teardown: false,
                            attempts: attempt,
                            output: Some(output),
                            extracted,
                            assertions: adapter_outcomes,
                            error: None,
                        }
                    }
                    Err(err) => NodeExecutionResult {
                        node_id: node.id.clone(),
                        node_type: node.node_type.clone(),
                        status: RunStatus::Error,
                        duration_ms: start.elapsed().as_millis() as u64,
                        teardown: false,
                        attempts: attempt,
                        output: None,
                        extracted: HashMap::new(),
                        assertions: Vec::new(),
                        error: Some(ctx.redact_str(&err.to_string())),
                    },
                }
            }
            other => NodeExecutionResult {
                node_id: node.id.clone(),
                node_type: node.node_type.clone(),
                status: RunStatus::Error,
                duration_ms: start.elapsed().as_millis() as u64,
                teardown: false,
                attempts: attempt,
                output: None,
                extracted: HashMap::new(),
                assertions: Vec::new(),
                error: Some(format!("Unsupported node type '{other}'")),
            },
        }
    }

    fn finish_runner_with_outcomes(
        &self,
        node: &NodeSpec,
        ctx: &ExecutionContext,
        attempt: u32,
        start: Instant,
        res: Result<(NodeOutput, Vec<AssertionOutcome>)>,
    ) -> NodeExecutionResult {
        match res {
            Ok((output, mut outcomes)) => {
                for o in &mut outcomes {
                    o.message = ctx.redact_str(&o.message);
                    o.actual = ctx.redact_str(&o.actual);
                }
                let extra: Vec<AssertionOutcome> = node
                    .assertions
                    .iter()
                    .map(|r| evaluate_assertion(&output, r))
                    .collect();
                outcomes.extend(extra);

                let extracted = extract_values(&output, &node.extract);
                let all_passed = outcomes.iter().all(|a| a.passed);
                NodeExecutionResult {
                    node_id: node.id.clone(),
                    node_type: node.node_type.clone(),
                    status: if all_passed {
                        RunStatus::Passed
                    } else {
                        RunStatus::Failed
                    },
                    duration_ms: output.latency_ms,
                    teardown: false,
                    attempts: attempt,
                    output: Some(output),
                    extracted,
                    assertions: outcomes,
                    error: None,
                }
            }
            Err(err) => NodeExecutionResult {
                node_id: node.id.clone(),
                node_type: node.node_type.clone(),
                status: RunStatus::Error,
                duration_ms: start.elapsed().as_millis() as u64,
                teardown: false,
                attempts: attempt,
                output: None,
                extracted: HashMap::new(),
                assertions: Vec::new(),
                error: Some(ctx.redact_str(&err.to_string())),
            },
        }
    }

    fn finish_runner_attempt(
        &self,
        node: &NodeSpec,
        attempt: u32,
        start: Instant,
        res: Result<NodeOutput>,
    ) -> NodeExecutionResult {
        match res {
            Ok(output) => {
                let extracted = extract_values(&output, &node.extract);
                let assertions: Vec<AssertionOutcome> = node
                    .assertions
                    .iter()
                    .map(|r| evaluate_assertion(&output, r))
                    .collect();
                let all_passed = assertions.iter().all(|a| a.passed);
                NodeExecutionResult {
                    node_id: node.id.clone(),
                    node_type: node.node_type.clone(),
                    status: if all_passed {
                        RunStatus::Passed
                    } else {
                        RunStatus::Failed
                    },
                    duration_ms: output.latency_ms,
                    teardown: false,
                    attempts: attempt,
                    output: Some(output),
                    extracted,
                    assertions,
                    error: None,
                }
            }
            Err(err) => NodeExecutionResult {
                node_id: node.id.clone(),
                node_type: node.node_type.clone(),
                status: RunStatus::Error,
                duration_ms: start.elapsed().as_millis() as u64,
                teardown: false,
                attempts: attempt,
                output: None,
                extracted: HashMap::new(),
                assertions: Vec::new(),
                error: Some(err.to_string()),
            },
        }
    }
}
