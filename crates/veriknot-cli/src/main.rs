use anyhow::{Context, Result};
use clap::{Parser, Subcommand};
use std::collections::HashMap;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::process::ExitCode;
use std::sync::Arc;
use tokio::sync::watch;
use tracing_subscriber::EnvFilter;
use veriknot_core::{
    builtin_templates, find_template, import_curl, import_har, import_openapi, import_postman,
    parse_flow_yaml, validate_flow, FlowRunResult, RunStatus,
};
use veriknot_runners::{FlowExecutor, NetworkPolicy};
use veriknot_scheduler::Scheduler;
use veriknot_server::AppState;
use veriknot_storage::{RetentionPolicy, Storage};

mod mcp;

const SEED_FLOW_YAML: &str = include_str!("../../../examples/http-health.veriknot.yaml");

#[derive(Parser)]
#[command(
    name = "veriknot",
    version,
    about = "Scheduled Visual AAA Testing & Synthetic Monitoring CLI"
)]
struct Cli {
    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand)]
enum Commands {
    /// Start the VeriKnot Web UI, API server, and Cron scheduler
    Serve {
        #[arg(long, default_value = "127.0.0.1")]
        host: String,
        #[arg(long, default_value_t = 8080)]
        port: u16,
        #[arg(long, default_value = "sqlite://veriknot.db")]
        db: String,
        #[arg(long, default_value_t = 16)]
        concurrency: usize,
        /// Disable cli_act node execution for shared/untrusted deployments
        #[arg(long)]
        disable_cli_runner: bool,
        /// Require this token for the API and Web Studio (Bearer token or login cookie)
        #[arg(long, env = "VERIKNOT_ADMIN_TOKEN", hide_env_values = true)]
        admin_token: Option<String>,
        /// Block flow requests to loopback, private, and link-local networks (SSRF guard)
        #[arg(long)]
        block_private_networks: bool,
        /// Host exempt from --block-private-networks (repeatable)
        #[arg(long = "allow-host", value_name = "HOST")]
        allow_hosts: Vec<String>,
        /// Origin allowed for cross-origin API requests (repeatable; default: same-origin only)
        #[arg(long = "cors-origin", value_name = "ORIGIN")]
        cors_origins: Vec<String>,
        /// Watch a directory for *.veriknot.yaml files and auto-sync them (GitOps)
        #[arg(long, env = "VERIKNOT_WATCH_DIR", value_name = "DIR")]
        watch_dir: Option<PathBuf>,
        /// Delete flows from SQLite when their YAML file is removed from --watch-dir
        #[arg(long)]
        watch_dir_prune: bool,
        /// Retain run history for this many days before automatic pruning (overrides passed/failed defaults when set)
        #[arg(long, env = "VERIKNOT_RETENTION_DAYS")]
        retention_days: Option<i64>,
        /// Retain PASSED run history for this many days before automatic pruning
        #[arg(long, default_value_t = 7, env = "RETENTION_PASSED_DAYS")]
        retention_passed_days: i64,
        /// Retain FAILED/ERROR run history for this many days before automatic pruning
        #[arg(long, default_value_t = 30, env = "RETENTION_FAILED_DAYS")]
        retention_failed_days: i64,
        /// Emit Secure flag on session cookies (enable behind HTTPS reverse proxies)
        #[arg(long, env = "VERIKNOT_COOKIE_SECURE")]
        cookie_secure: bool,
        /// Trusted reverse-proxy IP or CIDR for X-Forwarded-For rate-limit resolution (repeatable or comma-separated)
        #[arg(long = "trusted-proxies", value_name = "IP_OR_CIDR", env = "VERIKNOT_TRUSTED_PROXIES", value_delimiter = ',')]
        trusted_proxies: Vec<String>,
    },
    /// Execute a .veriknot.yaml flow once from the terminal or CI
    Run {
        file: PathBuf,
        #[arg(long)]
        json: bool,
        /// Output format: text, json, or markdown-summary
        #[arg(long, default_value = "text")]
        format: String,
        /// Override environment variables (KEY=VALUE)
        #[arg(long = "env", value_name = "KEY=VALUE")]
        env_vars: Vec<String>,
    },
    /// Validate a .veriknot.yaml flow schema and DAG without executing
    Validate { file: PathBuf },
    /// Bootstrap a starter .veriknot.yaml flow file
    Init {
        #[arg(default_value = "flow.veriknot.yaml")]
        output: PathBuf,
        #[arg(long, default_value = "http")]
        template: String,
        #[arg(long)]
        force: bool,
        /// List all available built-in flow templates and exit
        #[arg(long)]
        list: bool,
    },
    /// Import a cURL, OpenAPI 3.x, Postman v2.1, or HAR file into .veriknot.yaml
    Import {
        /// Format ('curl', 'openapi', 'postman', 'har') OR input file path when using --format
        file_or_format: PathBuf,
        /// Input file path when the first argument is a format (e.g. `veriknot import postman col.json`)
        target: Option<PathBuf>,
        #[arg(long, default_value = "curl")]
        format: String,
        #[arg(short, long)]
        output: Option<PathBuf>,
    },
    /// Start a built-in Model Context Protocol (MCP) stdio server for AI coding agents
    Mcp {
        #[arg(long, default_value = "sqlite://veriknot.db")]
        db: String,
        #[arg(long, default_value = ".")]
        dir: PathBuf,
    },
}

#[tokio::main]
async fn main() -> ExitCode {
    if let Err(err) = tracing_subscriber::fmt()
        .with_env_filter(EnvFilter::from_default_env().add_directive("info".parse().unwrap()))
        .try_init()
    {
        eprintln!("Warning: failed to initialize logger: {err}");
    }

    let cli = Cli::parse();
    match run_cli(cli).await {
        Ok(code) => code,
        Err(err) => {
            eprintln!("Error: {err:#}");
            ExitCode::FAILURE
        }
    }
}

async fn run_cli(cli: Cli) -> Result<ExitCode> {
    match cli.command {
        Commands::Serve {
            host,
            port,
            db,
            concurrency,
            disable_cli_runner,
            admin_token,
            block_private_networks,
            allow_hosts,
            cors_origins,
            watch_dir,
            watch_dir_prune,
            retention_days,
            retention_passed_days,
            retention_failed_days,
            cookie_secure,
            trusted_proxies,
        } => {
            let storage = Arc::new(Storage::connect(&db).await?);
            if storage.list_flows().await?.is_empty() {
                if let Ok(seed_spec) = parse_flow_yaml(SEED_FLOW_YAML) {
                    let _ = storage.upsert_flow(&seed_spec, SEED_FLOW_YAML, false).await;
                }
            }

            let policy = NetworkPolicy {
                block_private: block_private_networks,
                allow_hosts,
            };
            let resolver = Arc::new(veriknot_scheduler::StorageFlowResolver::new(storage.clone()));
            let executor = Arc::new(
                FlowExecutor::with_policy(!disable_cli_runner, policy).with_resolver(resolver),
            );
            let retention_policy = match retention_days {
                Some(days) => RetentionPolicy {
                    passed_days: days,
                    failed_days: days,
                },
                None => RetentionPolicy {
                    passed_days: retention_passed_days,
                    failed_days: retention_failed_days,
                },
            };
            let scheduler = Arc::new(
                Scheduler::new(storage.clone(), executor, concurrency)
                    .with_retention_policy(retention_policy),
            );

            let (shutdown_tx, shutdown_rx) = watch::channel(false);
            let watch_handle = watch_dir.map(|dir| {
                let st = storage.clone();
                let rx = shutdown_rx.clone();
                tokio::spawn(async move {
                    veriknot_scheduler::watch_flows_dir(
                        dir,
                        st,
                        watch_dir_prune,
                        std::time::Duration::from_secs(5),
                        rx,
                    )
                    .await
                })
            });
            let sched_handle = {
                let s = scheduler.clone();
                tokio::spawn(async move { s.start(shutdown_rx).await })
            };

            let addr: SocketAddr = format!("{host}:{port}").parse()?;
            let admin_token = admin_token.map(|t| t.trim().to_string()).filter(|t| !t.is_empty());
            if admin_token.is_none() && !addr.ip().is_loopback() {
                tracing::warn!(
                    "Listening on {addr} WITHOUT authentication: anyone who can reach this port can run flows. Set --admin-token or VERIKNOT_ADMIN_TOKEN."
                );
            }
            if admin_token.is_some() {
                tracing::info!("Admin token authentication enabled");
            }
            let state = AppState { storage, scheduler };
            let opts = veriknot_server::ServerOptions {
                admin_token,
                cors_origins,
                cookie_secure,
                trusted_proxies,
            };
            let server_res = veriknot_server::serve_with_options(addr, state, opts).await;
            let _ = shutdown_tx.send(true);
            let _ = sched_handle.await;
            if let Some(wh) = watch_handle {
                let _ = wh.await;
            }
            server_res?;
            Ok(ExitCode::SUCCESS)
        }
        Commands::Validate { file } => {
            let content = std::fs::read_to_string(&file)
                .with_context(|| format!("Failed to read {}", file.display()))?;
            let flow = parse_flow_yaml(&content)?;
            let order = validate_flow(&flow)?;
            println!(
                "OK: '{}' (id: {}, {} nodes) — topological order: {}",
                flow.name,
                flow.id,
                flow.nodes.len(),
                order.join(" -> ")
            );
            Ok(ExitCode::SUCCESS)
        }
        Commands::Run {
            file,
            json,
            format,
            env_vars,
        } => {
            let content = std::fs::read_to_string(&file)
                .with_context(|| format!("Failed to read {}", file.display()))?;
            let flow = parse_flow_yaml(&content)?;
            let mut env = HashMap::new();
            for item in env_vars {
                if let Some((k, v)) = item.split_once('=') {
                    env.insert(k.to_string(), v.to_string());
                }
            }

            let executor = FlowExecutor::new();
            let result = executor.execute(&flow, env, HashMap::new()).await?;

            let fmt = if json {
                "json"
            } else {
                format.trim()
            };
            match fmt.to_ascii_lowercase().as_str() {
                "json" => println!("{}", serde_json::to_string_pretty(&result)?),
                "markdown-summary" | "markdown" => {
                    println!("{}", format_markdown_summary(&flow.name, &result));
                }
                _ => {
                    println!(
                        "Flow '{}' [{}] — {:?} ({} ms)",
                        flow.name, result.flow_id, result.status, result.duration_ms
                    );
                    for node in &result.nodes {
                        let teardown_tag = if node.teardown { " [teardown]" } else { "" };
                        println!(
                            "  - {} ({}){} => {:?} [{} ms, attempts: {}]",
                            node.node_id,
                            node.node_type,
                            teardown_tag,
                            node.status,
                            node.duration_ms,
                            node.attempts
                        );
                        for a in &node.assertions {
                            let mark = if a.passed { "PASS" } else { "FAIL" };
                            println!("      [{mark}] {}: {}", a.assertion_type, a.message);
                        }
                        if let Some(err) = &node.error {
                            println!("      [ERROR] {err}");
                        }
                    }
                }
            }

            if result.status == RunStatus::Passed {
                Ok(ExitCode::SUCCESS)
            } else {
                Ok(ExitCode::FAILURE)
            }
        }
        Commands::Init {
            output,
            template,
            force,
            list,
        } => {
            if list {
                println!("Available built-in templates:");
                for tpl in builtin_templates() {
                    println!("  {:<12} [{}] {} — {}", tpl.id, tpl.category, tpl.name, tpl.description);
                }
                return Ok(ExitCode::SUCCESS);
            }
            init_flow_file(&output, &template, force)?;
            println!(
                "Created '{}' from '{}' template.\nNext steps:\n  veriknot validate {}\n  veriknot run {}",
                output.display(),
                template,
                output.display(),
                output.display()
            );
            Ok(ExitCode::SUCCESS)
        }
        Commands::Import {
            file_or_format,
            target,
            format,
            output,
        } => {
            let (resolved_format, resolved_file) = if let Some(t) = target {
                (file_or_format.to_string_lossy().to_string(), t)
            } else {
                (format, file_or_format)
            };
            let content = std::fs::read_to_string(&resolved_file)
                .with_context(|| format!("Failed to read {}", resolved_file.display()))?;
            let spec = match resolved_format.trim().to_ascii_lowercase().as_str() {
                "curl" => import_curl(&content)?,
                "openapi" => import_openapi(&content, 20)?,
                "postman" => import_postman(&content)?,
                "har" => import_har(&content, 30)?,
                other => anyhow::bail!(
                    "Unsupported format '{other}'. Use 'curl', 'openapi', 'postman', or 'har'."
                ),
            };
            validate_flow(&spec)?;
            let yaml = serde_yaml::to_string(&spec)?;
            if let Some(out_path) = output {
                if let Some(parent) = out_path.parent() {
                    if !parent.as_os_str().is_empty() {
                        std::fs::create_dir_all(parent)?;
                    }
                }
                std::fs::write(&out_path, &yaml)
                    .with_context(|| format!("Failed to write {}", out_path.display()))?;
                println!(
                    "Imported '{}' ({} nodes) -> {}",
                    spec.name,
                    spec.nodes.len(),
                    out_path.display()
                );
            } else {
                print!("{yaml}");
            }
            Ok(ExitCode::SUCCESS)
        }
        Commands::Mcp { db, dir } => {
            mcp::run_mcp_stdio(dir, db).await?;
            Ok(ExitCode::SUCCESS)
        }
    }
}

fn init_flow_file(output: &std::path::Path, template: &str, force: bool) -> Result<&'static str> {
    let tpl = find_template(template).ok_or_else(|| {
        let ids: Vec<&str> = builtin_templates().iter().map(|t| t.id).collect();
        anyhow::anyhow!(
            "Unknown template '{template}'. Supported templates: {}",
            ids.join(", ")
        )
    })?;
    let content = tpl.dsl_yaml;

    if output.exists() && !force {
        anyhow::bail!(
            "File '{}' already exists. Pass --force to overwrite.",
            output.display()
        );
    }

    if let Some(parent) = output.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent).with_context(|| {
                format!("Failed to create parent directory {}", parent.display())
            })?;
        }
    }

    std::fs::write(output, content)
        .with_context(|| format!("Failed to write {}", output.display()))?;
    Ok(content)
}

fn format_markdown_summary(flow_name: &str, result: &FlowRunResult) -> String {
    let badge = match result.status {
        RunStatus::Passed => "✅ PASSED",
        RunStatus::Failed => "❌ FAILED",
        RunStatus::Error => "⚠️ ERROR",
        RunStatus::Skipped => "⏭️ SKIPPED",
    };
    let mut out = format!(
        "### VeriKnot AAA Summary: {flow_name} (`{}`)\n\n**Result:** {badge} · **Duration:** {} ms\n\n| Step | Type | Status | Latency | Details |\n|---|---|---|---|---|\n",
        result.flow_id, result.duration_ms
    );

    for node in &result.nodes {
        let step_label = if node.teardown {
            format!("`{}` *(finally)*", node.node_id)
        } else {
            format!("`{}`", node.node_id)
        };
        let status_label = match node.status {
            RunStatus::Passed => "✅ PASSED",
            RunStatus::Failed => "❌ FAILED",
            RunStatus::Error => "⚠️ ERROR",
            RunStatus::Skipped => "⏭️ SKIPPED",
        };
        let mut details = Vec::new();
        for a in &node.assertions {
            if !a.passed {
                details.push(format!(
                    "**{}**: expected `{}`, got `{}`",
                    a.assertion_type,
                    a.expected.replace('|', "\\|"),
                    a.actual.replace('|', "\\|")
                ));
            }
        }
        if let Some(err) = &node.error {
            details.push(err.replace('|', "\\|").replace('\n', " "));
        }
        let detail_str = if details.is_empty() {
            let passed_count = node.assertions.iter().filter(|a| a.passed).count();
            if passed_count > 0 {
                format!("{passed_count} assertion(s) passed")
            } else {
                "—".to_string()
            }
        } else {
            details.join("; ")
        };
        out.push_str(&format!(
            "| {step_label} | `{}` | {status_label} | {} ms | {detail_str} |\n",
            node.node_type, node.duration_ms
        ));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cli_init_creates_valid_http_and_cli_templates() {
        let dir = std::env::temp_dir().join(format!(
            "veriknot-init-test-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();

        let http_path = dir.join("http.veriknot.yaml");
        let written_http = init_flow_file(&http_path, "http", false).unwrap();
        let parsed_http = parse_flow_yaml(written_http).unwrap();
        assert!(!validate_flow(&parsed_http).unwrap().is_empty());

        // Refuses overwrite when force = false
        assert!(init_flow_file(&http_path, "cli", false).is_err());

        // Overwrites when force = true
        let written_cli = init_flow_file(&http_path, "cli", true).unwrap();
        let parsed_cli = parse_flow_yaml(written_cli).unwrap();
        assert!(!validate_flow(&parsed_cli).unwrap().is_empty());

        // Supports auth-chain, adapter, and graphql-ws templates
        for id in ["auth-chain", "adapter", "graphql-ws"] {
            let p = dir.join(format!("{id}.veriknot.yaml"));
            let content = init_flow_file(&p, id, false).unwrap();
            let parsed = parse_flow_yaml(content).unwrap();
            assert!(!validate_flow(&parsed).unwrap().is_empty());
        }

        // Rejects unknown template
        assert!(init_flow_file(&dir.join("bad.yaml"), "unknown-tpl", false).is_err());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn markdown_summary_renders_steps_and_failures() {
        let result: FlowRunResult = serde_json::from_value(serde_json::json!({
            "run_id": "r1",
            "flow_id": "checkout-flow",
            "status": "FAILED",
            "duration_ms": 210,
            "started_at": "2026-12-13T00:00:00Z",
            "finished_at": "2026-12-13T00:00:00Z",
            "nodes": [
                {
                    "node_id": "charge",
                    "node_type": "http_act",
                    "status": "FAILED",
                    "teardown": false,
                    "duration_ms": 150,
                    "attempts": 1,
                    "output": null,
                    "extracted": {},
                    "assertions": [{
                        "rule_id": null,
                        "assertion_type": "status_code",
                        "target": "status",
                        "passed": false,
                        "expected": "200",
                        "actual": "500",
                        "message": "status mismatch"
                    }],
                    "error": null
                },
                {
                    "node_id": "cleanup",
                    "node_type": "cli_act",
                    "status": "PASSED",
                    "teardown": true,
                    "duration_ms": 60,
                    "attempts": 1,
                    "output": null,
                    "extracted": {},
                    "assertions": [],
                    "error": null
                }
            ]
        }))
        .unwrap();
        let md = format_markdown_summary("Checkout Flow", &result);
        assert!(md.contains("❌ FAILED"));
        assert!(md.contains("`charge`"));
        assert!(md.contains("`cleanup` *(finally)*"));
        assert!(md.contains("expected `200`, got `500`"));
    }
}
