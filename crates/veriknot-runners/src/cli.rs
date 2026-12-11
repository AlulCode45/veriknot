use crate::NodeRunner;
use anyhow::{anyhow, Result};
use async_trait::async_trait;
use serde::Deserialize;
use std::collections::HashMap;
use std::time::{Duration, Instant};
use tokio::process::Command;
use veriknot_core::{ExecutionContext, NodeOutput, NodeSpec};

const MAX_STREAM_BYTES: usize = 256 * 1024;
const DEFAULT_CLI_TIMEOUT_MS: u64 = 30_000;

#[derive(Debug, Deserialize)]
struct CliConfig {
    command: String,
    #[serde(default)]
    args: Vec<String>,
    #[serde(default)]
    shell: bool,
    #[serde(default)]
    cwd: Option<String>,
    #[serde(default)]
    env: HashMap<String, String>,
    #[serde(default = "default_cli_timeout")]
    timeout_ms: u64,
}

fn default_cli_timeout() -> u64 {
    DEFAULT_CLI_TIMEOUT_MS
}

/// Executes local CLI commands or shell scripts for `cli_act` nodes.
pub struct CliActRunner;

impl Default for CliActRunner {
    fn default() -> Self {
        Self
    }
}

impl CliActRunner {
    pub fn new() -> Self {
        Self
    }
}

#[async_trait]
impl NodeRunner for CliActRunner {
    fn node_type(&self) -> &'static str {
        "cli_act"
    }

    async fn execute(&self, node: &NodeSpec, ctx: &ExecutionContext) -> Result<NodeOutput> {
        let cfg: CliConfig = serde_json::from_value(node.config.clone())
            .map_err(|e| anyhow!("Invalid cli_act config in node '{}': {e}", node.id))?;

        let rendered_cmd = ctx.interpolate_str(&cfg.command);
        let mut cmd = if cfg.shell {
            let full = if cfg.args.is_empty() {
                rendered_cmd
            } else {
                let joined: Vec<String> = cfg
                    .args
                    .iter()
                    .map(|a| ctx.interpolate_str(a))
                    .collect();
                format!("{} {}", rendered_cmd, joined.join(" "))
            };
            #[cfg(windows)]
            let c = {
                let mut cmd = Command::new("cmd");
                cmd.args(["/C", &full]);
                cmd
            };
            #[cfg(not(windows))]
            let c = {
                let mut cmd = Command::new("sh");
                cmd.args(["-c", &full]);
                cmd
            };
            c
        } else {
            let mut c = Command::new(&rendered_cmd);
            let rendered_args: Vec<String> = cfg
                .args
                .iter()
                .map(|a| ctx.interpolate_str(a))
                .collect();
            c.args(rendered_args);
            c
        };

        if let Some(ref dir) = cfg.cwd {
            cmd.current_dir(ctx.interpolate_str(dir));
        }
        for (k, v) in &cfg.env {
            cmd.env(k, ctx.interpolate_str(v));
        }
        cmd.kill_on_drop(true);

        let start = Instant::now();
        let output = tokio::time::timeout(Duration::from_millis(cfg.timeout_ms), cmd.output())
            .await
            .map_err(|_| anyhow!("CLI command timed out after {} ms", cfg.timeout_ms))?
            .map_err(|e| anyhow!("Failed to execute CLI command: {e}"))?;
        let latency_ms = start.elapsed().as_millis() as u64;

        let stdout_trunc = output.stdout.len() > MAX_STREAM_BYTES;
        let stderr_trunc = output.stderr.len() > MAX_STREAM_BYTES;
        let stdout_slice = if stdout_trunc {
            &output.stdout[..MAX_STREAM_BYTES]
        } else {
            &output.stdout[..]
        };
        let stderr_slice = if stderr_trunc {
            &output.stderr[..MAX_STREAM_BYTES]
        } else {
            &output.stderr[..]
        };

        let stdout_str = String::from_utf8_lossy(stdout_slice).into_owned();
        let stderr_str = String::from_utf8_lossy(stderr_slice).into_owned();
        let body_json = if !stdout_trunc {
            serde_json::from_str::<serde_json::Value>(stdout_str.trim()).ok()
        } else {
            None
        };

        Ok(NodeOutput {
            status_code: None,
            exit_code: output.status.code(),
            stdout: Some(stdout_str.clone()),
            stderr: Some(stderr_str),
            latency_ms,
            headers: HashMap::new(),
            body: stdout_str,
            body_json,
            truncated: stdout_trunc || stderr_trunc,
            request_url: None,
            request_method: Some("CLI".to_string()),
            request_headers: HashMap::new(),
            extra: serde_json::Value::Null,
            ..Default::default()
        })
    }
}
