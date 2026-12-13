use anyhow::Result;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use veriknot_core::{parse_flow_yaml, validate_flow, FlowRunResult};
use veriknot_runners::FlowExecutor;
use veriknot_storage::Storage;

pub struct McpContext {
    pub workspace_dir: PathBuf,
    pub db_url: String,
}

fn rpc_ok(id: Value, result: Value) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "result": result
    })
}

fn rpc_err(id: Value, code: i64, message: impl Into<String>) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "error": { "code": code, "message": message.into() }
    })
}

pub async fn run_mcp_stdio(workspace_dir: PathBuf, db_url: String) -> Result<()> {
    let ctx = McpContext {
        workspace_dir,
        db_url,
    };
    let stdin = tokio::io::stdin();
    let mut stdout = tokio::io::stdout();
    let mut reader = BufReader::new(stdin).lines();

    while let Some(line) = reader.next_line().await? {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Some(resp) = handle_mcp_line(trimmed, &ctx).await {
            let encoded = serde_json::to_string(&resp)?;
            stdout.write_all(encoded.as_bytes()).await?;
            stdout.write_all(b"\n").await?;
            stdout.flush().await?;
        }
    }
    Ok(())
}

pub async fn handle_mcp_line(line: &str, ctx: &McpContext) -> Option<Value> {
    let req: Value = match serde_json::from_str(line) {
        Ok(r) => r,
        Err(e) => return Some(rpc_err(Value::Null, -32700, format!("Parse error: {e}"))),
    };

    // Notifications (no id) do not receive a JSON-RPC response
    let id = req.get("id").cloned()?;
    let method = req.get("method").and_then(|v| v.as_str()).unwrap_or("");
    let params = req.get("params").cloned().unwrap_or_else(|| json!({}));

    let resp = match method {
        "initialize" => rpc_ok(
            id,
            json!({
                "protocolVersion": "2024-11-05",
                "capabilities": { "tools": {} },
                "serverInfo": {
                    "name": "veriknot",
                    "version": env!("CARGO_PKG_VERSION")
                }
            }),
        ),
        "ping" => rpc_ok(id, json!({})),
        "tools/list" => rpc_ok(id, json!({ "tools": tool_definitions() })),
        "tools/call" => {
            let name = params.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let args = params
                .get("arguments")
                .cloned()
                .unwrap_or_else(|| json!({}));
            let (payload, is_error) = dispatch_tool(name, &args, ctx).await;
            rpc_ok(
                id,
                json!({
                    "content": [{
                        "type": "text",
                        "text": serde_json::to_string_pretty(&payload).unwrap_or_else(|_| payload.to_string())
                    }],
                    "isError": is_error
                }),
            )
        }
        other => rpc_err(id, -32601, format!("Method not found: {other}")),
    };

    Some(resp)
}

fn tool_definitions() -> Value {
    json!([
        {
            "name": "list_flows",
            "description": "List local *.veriknot.yaml flow files and stored flows in VeriKnot SQLite storage.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "dir": { "type": "string", "description": "Optional directory to scan for *.veriknot.yaml files" }
                }
            }
        },
        {
            "name": "validate_flow",
            "description": "Validate a .veriknot.yaml file or YAML string for schema, regex, and DAG acyclicity.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "file": { "type": "string", "description": "Path to .veriknot.yaml file" },
                    "yaml": { "type": "string", "description": "Raw .veriknot.yaml content" }
                }
            }
        },
        {
            "name": "run_flow",
            "description": "Execute a .veriknot.yaml flow and return a redacted AAA execution summary.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "file": { "type": "string", "description": "Path to .veriknot.yaml file" },
                    "flow_id": { "type": "string", "description": "ID of a flow stored in VeriKnot storage" }
                }
            }
        },
        {
            "name": "get_last_failure",
            "description": "Retrieve the latest FAILED or ERROR run details (redacted assertions, console/network errors) for AI triage.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "flow_id": { "type": "string", "description": "Optional flow ID to filter failures" }
                }
            }
        }
    ])
}

async fn dispatch_tool(name: &str, args: &Value, ctx: &McpContext) -> (Value, bool) {
    match name {
        "list_flows" => match tool_list_flows(args, ctx).await {
            Ok(v) => (v, false),
            Err(e) => (json!({ "error": e.to_string() }), true),
        },
        "validate_flow" => match tool_validate_flow(args, ctx) {
            Ok(v) => (v, false),
            Err(e) => (json!({ "error": e.to_string() }), true),
        },
        "run_flow" => match tool_run_flow(args, ctx).await {
            Ok(v) => (v, false),
            Err(e) => (json!({ "error": e.to_string() }), true),
        },
        "get_last_failure" => match tool_get_last_failure(args, ctx).await {
            Ok(v) => (v, false),
            Err(e) => (json!({ "error": e.to_string() }), true),
        },
        _ => (json!({ "error": format!("Unknown tool: {name}") }), true),
    }
}

fn scan_yaml_files(dir: &Path, depth: usize, out: &mut Vec<String>) {
    if depth > 3 {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if path.is_dir() {
            if matches!(name_str.as_ref(), ".git" | "target" | "node_modules" | "dist") {
                continue;
            }
            scan_yaml_files(&path, depth + 1, out);
        } else if name_str.ends_with(".veriknot.yaml") || name_str.ends_with(".veriknot.yml") {
            out.push(path.display().to_string());
        }
    }
}

async fn tool_list_flows(args: &Value, ctx: &McpContext) -> Result<Value> {
    let dir = args
        .get("dir")
        .and_then(|v| v.as_str())
        .map(PathBuf::from)
        .unwrap_or_else(|| ctx.workspace_dir.clone());
    let mut local_files = Vec::new();
    scan_yaml_files(&dir, 0, &mut local_files);
    local_files.sort();

    let mut stored_flows = Vec::new();
    if let Ok(storage) = Storage::connect(&ctx.db_url).await {
        if let Ok(list) = storage.list_flows().await {
            stored_flows = list
                .into_iter()
                .map(|f| {
                    json!({
                        "id": f.id,
                        "name": f.name,
                        "cron_expr": f.cron_expr,
                        "enabled": f.enabled
                    })
                })
                .collect();
        }
    }

    Ok(json!({
        "local_files": local_files,
        "stored_flows": stored_flows
    }))
}

fn tool_validate_flow(args: &Value, ctx: &McpContext) -> Result<Value> {
    let yaml = if let Some(raw) = args.get("yaml").and_then(|v| v.as_str()) {
        raw.to_string()
    } else if let Some(file) = args.get("file").and_then(|v| v.as_str()) {
        let path = resolve_path(&ctx.workspace_dir, file);
        std::fs::read_to_string(&path)?
    } else {
        anyhow::bail!("Provide either 'file' or 'yaml'");
    };

    match parse_flow_yaml(&yaml) {
        Ok(spec) => match validate_flow(&spec) {
            Ok(order) => Ok(json!({
                "valid": true,
                "flow_id": spec.id,
                "name": spec.name,
                "execution_order": order
            })),
            Err(err) => Ok(json!({
                "valid": false,
                "flow_id": spec.id,
                "error": err.to_string()
            })),
        },
        Err(err) => Ok(json!({
            "valid": false,
            "error": err.to_string()
        })),
    }
}

async fn tool_run_flow(args: &Value, ctx: &McpContext) -> Result<Value> {
    let (spec, env, secrets) = if let Some(file) = args.get("file").and_then(|v| v.as_str()) {
        let path = resolve_path(&ctx.workspace_dir, file);
        let content = std::fs::read_to_string(&path)?;
        let spec = parse_flow_yaml(&content)?;
        validate_flow(&spec)?;
        (spec, HashMap::new(), HashMap::new())
    } else if let Some(flow_id) = args.get("flow_id").and_then(|v| v.as_str()) {
        let storage = Storage::connect(&ctx.db_url).await?;
        let stored = storage
            .get_flow(flow_id)
            .await?
            .ok_or_else(|| anyhow::anyhow!("Flow '{flow_id}' not found in storage"))?;
        let spec = parse_flow_yaml(&stored.dsl_yaml)?;
        validate_flow(&spec)?;
        let (env, secrets) = storage.resolve_default_environment().await?;
        (spec, env, secrets)
    } else {
        anyhow::bail!("Provide either 'file' or 'flow_id'");
    };

    let result = FlowExecutor::new().execute(&spec, env, secrets).await?;
    Ok(summarize_run_for_mcp(&result))
}

async fn tool_get_last_failure(args: &Value, ctx: &McpContext) -> Result<Value> {
    let storage = Storage::connect(&ctx.db_url).await?;
    let flow_id = args.get("flow_id").and_then(|v| v.as_str());

    let candidate_flows: Vec<String> = if let Some(fid) = flow_id {
        vec![fid.to_string()]
    } else {
        storage
            .list_flows()
            .await?
            .into_iter()
            .map(|f| f.id)
            .collect()
    };

    let mut latest_fail: Option<FlowRunResult> = None;
    for fid in candidate_flows {
        let runs = storage.list_runs(&fid, 20).await?;
        for r in runs {
            if r.status == "FAILED" || r.status == "ERROR" {
                if let Some(full) = storage.get_run(&r.id).await? {
                    let is_newer = latest_fail
                        .as_ref()
                        .map(|cur| full.started_at > cur.started_at)
                        .unwrap_or(true);
                    if is_newer {
                        latest_fail = Some(full);
                    }
                    break;
                }
            }
        }
    }

    match latest_fail {
        Some(run) => Ok(summarize_run_for_mcp(&run)),
        None => Ok(json!({ "found": false, "message": "No recent failures found" })),
    }
}

fn summarize_run_for_mcp(result: &FlowRunResult) -> Value {
    let nodes: Vec<Value> = result
        .nodes
        .iter()
        .map(|n| {
            let failed_assertions: Vec<Value> = n
                .assertions
                .iter()
                .filter(|a| !a.passed)
                .map(|a| {
                    json!({
                        "type": a.assertion_type,
                        "target": a.target,
                        "expected": a.expected,
                        "actual": a.actual,
                        "message": a.message
                    })
                })
                .collect();
            json!({
                "node_id": n.node_id,
                "node_type": n.node_type,
                "status": n.status,
                "teardown": n.teardown,
                "duration_ms": n.duration_ms,
                "status_code": n.output.as_ref().and_then(|o| o.status_code),
                "failed_assertions": failed_assertions,
                "error": n.error,
                "console_errors": n.output.as_ref().map(|o| &o.console_errors),
                "failed_requests": n.output.as_ref().map(|o| &o.failed_requests)
            })
        })
        .collect();

    json!({
        "found": true,
        "run_id": result.run_id,
        "flow_id": result.flow_id,
        "status": result.status,
        "duration_ms": result.duration_ms,
        "started_at": result.started_at,
        "nodes": nodes
    })
}

fn resolve_path(base: &Path, raw: &str) -> PathBuf {
    let p = PathBuf::from(raw);
    if p.is_absolute() {
        p
    } else {
        base.join(p)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn mcp_protocol_initialize_list_and_call_tools() {
        let dir = std::env::temp_dir().join(format!(
            "veriknot-mcp-test-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let sample_flow = dir.join("sample.veriknot.yaml");
        std::fs::write(
            &sample_flow,
            r#"
schema_version: 1
id: mcp-sample
name: "MCP Sample"
nodes:
  - id: echo_ok
    type: cli_act
    config:
      command: "echo"
      args: ["ok"]
edges: []
"#,
        )
        .unwrap();

        let ctx = McpContext {
            workspace_dir: dir.clone(),
            db_url: "sqlite::memory:".to_string(),
        };

        // 1. initialize
        let init_resp = handle_mcp_line(
            r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}"#,
            &ctx,
        )
        .await
        .unwrap();
        assert_eq!(init_resp["result"]["serverInfo"]["name"], "veriknot");

        // 2. notification returns None
        assert!(handle_mcp_line(
            r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#,
            &ctx,
        )
        .await
        .is_none());

        // 3. tools/list
        let list_resp = handle_mcp_line(
            r#"{"jsonrpc":"2.0","id":2,"method":"tools/list"}"#,
            &ctx,
        )
        .await
        .unwrap();
        let tools = list_resp["result"]["tools"].as_array().unwrap();
        let names: Vec<&str> = tools.iter().map(|t| t["name"].as_str().unwrap()).collect();
        assert!(names.contains(&"list_flows"));
        assert!(names.contains(&"validate_flow"));
        assert!(names.contains(&"run_flow"));
        assert!(names.contains(&"get_last_failure"));

        // 4. tools/call -> list_flows
        let call_list = handle_mcp_line(
            r#"{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"list_flows","arguments":{}}}"#,
            &ctx,
        )
        .await
        .unwrap();
        let text = call_list["result"]["content"][0]["text"].as_str().unwrap();
        assert!(text.contains("sample.veriknot.yaml"));

        // 5. tools/call -> validate_flow & run_flow
        let call_val = handle_mcp_line(
            r#"{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"validate_flow","arguments":{"file":"sample.veriknot.yaml"}}}"#,
            &ctx,
        )
        .await
        .unwrap();
        assert!(call_val["result"]["content"][0]["text"]
            .as_str()
            .unwrap()
            .contains("\"valid\": true"));

        let call_run = handle_mcp_line(
            r#"{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"run_flow","arguments":{"file":"sample.veriknot.yaml"}}}"#,
            &ctx,
        )
        .await
        .unwrap();
        assert!(call_run["result"]["content"][0]["text"]
            .as_str()
            .unwrap()
            .contains("PASSED"));

        let _ = std::fs::remove_dir_all(&dir);
    }
}
