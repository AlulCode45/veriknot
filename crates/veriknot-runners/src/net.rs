use crate::NodeRunner;
use anyhow::{anyhow, Result};
use async_trait::async_trait;
use chrono::{DateTime, Utc};
use rustls_pki_types::ServerName;
use serde::Deserialize;
use serde_json::json;
use std::collections::{BTreeSet, HashMap};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio_rustls::rustls::{ClientConfig, RootCertStore};
use tokio_rustls::TlsConnector;
use veriknot_core::{AssertionOutcome, ExecutionContext, NodeOutput, NodeSpec};

const DEFAULT_NET_TIMEOUT_MS: u64 = 5_000;
const DEFAULT_TLS_TIMEOUT_MS: u64 = 10_000;
const MAX_BANNER_BYTES: usize = 4096;

#[derive(Debug, Deserialize)]
struct TcpConfig {
    host: String,
    port: u16,
    #[serde(default)]
    send: Option<String>,
    #[serde(default)]
    expect_banner: bool,
    #[serde(default = "default_net_timeout")]
    timeout_ms: u64,
}

#[derive(Debug, Deserialize)]
struct DnsConfig {
    host: String,
    #[serde(default = "default_dns_record_type")]
    record_type: String,
    #[serde(default)]
    expect_ip: Option<String>,
    #[serde(default = "default_net_timeout")]
    timeout_ms: u64,
}

#[derive(Debug, Deserialize)]
struct TlsConfig {
    host: String,
    #[serde(default = "default_tls_port")]
    port: u16,
    #[serde(default = "default_min_days")]
    min_days_remaining: i64,
    #[serde(default = "default_tls_timeout")]
    timeout_ms: u64,
}

fn default_net_timeout() -> u64 {
    DEFAULT_NET_TIMEOUT_MS
}

fn default_tls_timeout() -> u64 {
    DEFAULT_TLS_TIMEOUT_MS
}

fn default_dns_record_type() -> String {
    "ANY".to_string()
}

fn default_tls_port() -> u16 {
    443
}

fn default_min_days() -> i64 {
    14
}

/// Executes TCP port connectivity and optional banner checks for `tcp_act` nodes.
pub struct TcpActRunner;

impl Default for TcpActRunner {
    fn default() -> Self {
        Self::new()
    }
}

impl TcpActRunner {
    pub fn new() -> Self {
        Self
    }
}

#[async_trait]
impl NodeRunner for TcpActRunner {
    fn node_type(&self) -> &'static str {
        "tcp_act"
    }

    async fn execute(&self, node: &NodeSpec, ctx: &ExecutionContext) -> Result<NodeOutput> {
        let cfg: TcpConfig = serde_json::from_value(node.config.clone())
            .map_err(|e| anyhow!("Invalid tcp_act config in node '{}': {e}", node.id))?;
        let host = ctx.interpolate_str(cfg.host.trim());
        if host.is_empty() {
            anyhow::bail!("tcp_act node '{}' requires non-empty host", node.id);
        }
        let send_payload = cfg.send.as_deref().map(|s| ctx.interpolate_str(s));
        let timeout_dur = Duration::from_millis(cfg.timeout_ms.max(100));
        let start = Instant::now();

        let banner = tokio::time::timeout(timeout_dur, async {
            let mut stream = TcpStream::connect((host.as_str(), cfg.port))
                .await
                .map_err(|e| anyhow!("TCP connect to {host}:{} failed: {e}", cfg.port))?;

            if let Some(ref payload) = send_payload {
                if !payload.is_empty() {
                    stream.write_all(payload.as_bytes()).await?;
                }
            }

            if cfg.expect_banner {
                let mut buf = vec![0u8; MAX_BANNER_BYTES];
                let n = stream.read(&mut buf).await?;
                Ok::<Option<String>, anyhow::Error>(Some(
                    String::from_utf8_lossy(&buf[..n]).into_owned(),
                ))
            } else {
                Ok(None)
            }
        })
        .await
        .map_err(|_| anyhow!("TCP check timed out after {} ms", cfg.timeout_ms))??;

        let latency_ms = start.elapsed().as_millis() as u64;
        let body = banner.clone().unwrap_or_else(|| "connected".to_string());

        Ok(NodeOutput {
            status_code: Some(200),
            exit_code: None,
            stdout: None,
            stderr: None,
            latency_ms,
            headers: HashMap::new(),
            body,
            body_json: Some(json!({
                "host": host,
                "port": cfg.port,
                "connected": true,
                "banner": banner,
            })),
            truncated: false,
            request_url: Some(format!("tcp://{host}:{}", cfg.port)),
            request_method: Some("TCP".to_string()),
            request_headers: HashMap::new(),
            extra: json!({
                "host": host,
                "port": cfg.port,
            }),
            ..Default::default()
        })
    }
}

/// Executes DNS resolution checks for `dns_act` nodes.
pub struct DnsActRunner;

impl Default for DnsActRunner {
    fn default() -> Self {
        Self::new()
    }
}

impl DnsActRunner {
    pub fn new() -> Self {
        Self
    }

    pub async fn execute_dns(
        &self,
        node: &NodeSpec,
        ctx: &ExecutionContext,
    ) -> Result<(NodeOutput, Vec<AssertionOutcome>)> {
        let cfg: DnsConfig = serde_json::from_value(node.config.clone())
            .map_err(|e| anyhow!("Invalid dns_act config in node '{}': {e}", node.id))?;
        let host = ctx.interpolate_str(cfg.host.trim());
        if host.is_empty() {
            anyhow::bail!("dns_act node '{}' requires non-empty host", node.id);
        }
        let rtype = cfg.record_type.trim().to_ascii_uppercase();
        let expect_ip = cfg
            .expect_ip
            .as_deref()
            .map(|s| ctx.interpolate_str(s).trim().to_string())
            .filter(|s| !s.is_empty());

        let timeout_dur = Duration::from_millis(cfg.timeout_ms.max(100));
        let start = Instant::now();

        let addrs = tokio::time::timeout(timeout_dur, tokio::net::lookup_host((host.as_str(), 0)))
            .await
            .map_err(|_| anyhow!("DNS lookup for '{host}' timed out after {} ms", cfg.timeout_ms))?
            .map_err(|e| anyhow!("DNS lookup for '{host}' failed: {e}"))?;

        let mut ips = BTreeSet::new();
        for addr in addrs {
            let ip = addr.ip();
            let keep = match rtype.as_str() {
                "A" => ip.is_ipv4(),
                "AAAA" => ip.is_ipv6(),
                _ => true,
            };
            if keep {
                ips.insert(ip.to_string());
            }
        }
        let ip_list: Vec<String> = ips.into_iter().collect();
        let latency_ms = start.elapsed().as_millis() as u64;

        let outcome = if ip_list.is_empty() {
            AssertionOutcome {
                rule_id: None,
                assertion_type: "dns:resolve".to_string(),
                target: host.clone(),
                passed: false,
                expected: format!("{rtype} record"),
                actual: "none".to_string(),
                message: format!("No {rtype} DNS records resolved for '{host}'"),
            }
        } else if let Some(ref expected) = expect_ip {
            let matched = ip_list.iter().any(|ip| ip == expected);
            AssertionOutcome {
                rule_id: None,
                assertion_type: "dns:resolve".to_string(),
                target: host.clone(),
                passed: matched,
                expected: expected.clone(),
                actual: ip_list.join(", "),
                message: if matched {
                    format!("DNS '{host}' resolved expected IP {expected}")
                } else {
                    format!(
                        "DNS '{host}' resolved [{}], expected '{expected}'",
                        ip_list.join(", ")
                    )
                },
            }
        } else {
            AssertionOutcome {
                rule_id: None,
                assertion_type: "dns:resolve".to_string(),
                target: host.clone(),
                passed: true,
                expected: "resolved".to_string(),
                actual: ip_list.join(", "),
                message: format!("DNS '{host}' resolved {} address(es)", ip_list.len()),
            }
        };

        let body_json = json!({
            "host": host,
            "record_type": rtype,
            "ips": ip_list,
        });
        let output = NodeOutput {
            status_code: Some(if outcome.passed { 200 } else { 404 }),
            exit_code: None,
            stdout: None,
            stderr: None,
            latency_ms,
            headers: HashMap::new(),
            body: body_json.to_string(),
            body_json: Some(body_json),
            truncated: false,
            request_url: Some(format!("dns://{host}")),
            request_method: Some("DNS".to_string()),
            request_headers: HashMap::new(),
            extra: json!({ "record_type": rtype }),
            ..Default::default()
        };

        Ok((output, vec![outcome]))
    }
}

#[async_trait]
impl NodeRunner for DnsActRunner {
    fn node_type(&self) -> &'static str {
        "dns_act"
    }

    async fn execute(&self, node: &NodeSpec, ctx: &ExecutionContext) -> Result<NodeOutput> {
        let (output, _) = self.execute_dns(node, ctx).await?;
        Ok(output)
    }
}

/// Executes TLS handshake and X.509 certificate expiry checks for `tls_act` nodes.
pub struct TlsActRunner {
    connector: TlsConnector,
}

impl Default for TlsActRunner {
    fn default() -> Self {
        Self::new()
    }
}

impl TlsActRunner {
    pub fn new() -> Self {
        let mut root_store = RootCertStore::empty();
        root_store.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
        #[allow(deprecated)]
        let provider = Arc::new(tokio_rustls::rustls::crypto::ring::default_provider());
        let config = ClientConfig::builder_with_provider(provider)
            .with_safe_default_protocol_versions()
            .expect("valid TLS versions")
            .with_root_certificates(root_store)
            .with_no_client_auth();
        Self {
            connector: TlsConnector::from(Arc::new(config)),
        }
    }

    pub async fn execute_tls(
        &self,
        node: &NodeSpec,
        ctx: &ExecutionContext,
    ) -> Result<(NodeOutput, Vec<AssertionOutcome>)> {
        let cfg: TlsConfig = serde_json::from_value(node.config.clone())
            .map_err(|e| anyhow!("Invalid tls_act config in node '{}': {e}", node.id))?;
        let host = ctx.interpolate_str(cfg.host.trim());
        if host.is_empty() {
            anyhow::bail!("tls_act node '{}' requires non-empty host", node.id);
        }

        let server_name = ServerName::try_from(host.clone())
            .map_err(|e| anyhow!("Invalid TLS server name '{host}': {e}"))?;
        let timeout_dur = Duration::from_millis(cfg.timeout_ms.max(100));
        let start = Instant::now();

        let (subject, issuer, not_before_ts, not_after_ts) =
            tokio::time::timeout(timeout_dur, async {
                let tcp = TcpStream::connect((host.as_str(), cfg.port))
                    .await
                    .map_err(|e| anyhow!("TLS TCP connect to {host}:{} failed: {e}", cfg.port))?;
                let tls = self
                    .connector
                    .connect(server_name, tcp)
                    .await
                    .map_err(|e| anyhow!("TLS handshake with {host}:{} failed: {e}", cfg.port))?;
                let (_, conn) = tls.get_ref();
                let certs = conn
                    .peer_certificates()
                    .ok_or_else(|| anyhow!("No peer certificates presented by {host}"))?;
                let leaf = certs
                    .first()
                    .ok_or_else(|| anyhow!("Empty peer certificate chain for {host}"))?;
                let (_, cert) = x509_parser::parse_x509_certificate(leaf.as_ref())
                    .map_err(|e| anyhow!("Failed to parse X.509 certificate: {e}"))?;
                Ok::<_, anyhow::Error>((
                    cert.subject().to_string(),
                    cert.issuer().to_string(),
                    cert.validity().not_before.timestamp(),
                    cert.validity().not_after.timestamp(),
                ))
            })
            .await
            .map_err(|_| anyhow!("TLS check timed out after {} ms", cfg.timeout_ms))??;

        let latency_ms = start.elapsed().as_millis() as u64;
        let now_ts = Utc::now().timestamp();
        let days_remaining = (not_after_ts - now_ts) / 86_400;
        let not_before = DateTime::from_timestamp(not_before_ts, 0)
            .map(|d| d.to_rfc3339())
            .unwrap_or_default();
        let not_after = DateTime::from_timestamp(not_after_ts, 0)
            .map(|d| d.to_rfc3339())
            .unwrap_or_default();

        let outcome = evaluate_tls_expiry(days_remaining, cfg.min_days_remaining);
        let body_json = json!({
            "host": host,
            "port": cfg.port,
            "subject": subject,
            "issuer": issuer,
            "not_before": not_before,
            "not_after": not_after,
            "days_remaining": days_remaining,
        });

        let output = NodeOutput {
            status_code: Some(if outcome.passed { 200 } else { 526 }),
            exit_code: None,
            stdout: None,
            stderr: None,
            latency_ms,
            headers: HashMap::new(),
            body: body_json.to_string(),
            body_json: Some(body_json),
            truncated: false,
            request_url: Some(format!("tls://{host}:{}", cfg.port)),
            request_method: Some("TLS".to_string()),
            request_headers: HashMap::new(),
            extra: json!({ "days_remaining": days_remaining }),
            ..Default::default()
        };

        Ok((output, vec![outcome]))
    }
}

#[async_trait]
impl NodeRunner for TlsActRunner {
    fn node_type(&self) -> &'static str {
        "tls_act"
    }

    async fn execute(&self, node: &NodeSpec, ctx: &ExecutionContext) -> Result<NodeOutput> {
        let (output, _) = self.execute_tls(node, ctx).await?;
        Ok(output)
    }
}

pub fn evaluate_tls_expiry(days_remaining: i64, min_days_remaining: i64) -> AssertionOutcome {
    let passed = days_remaining >= min_days_remaining;
    AssertionOutcome {
        rule_id: None,
        assertion_type: "tls:expiry".to_string(),
        target: "days_remaining".to_string(),
        passed,
        expected: format!(">= {min_days_remaining} days"),
        actual: format!("{days_remaining} days"),
        message: if passed {
            format!("TLS certificate valid for {days_remaining} more days (min {min_days_remaining})")
        } else {
            format!(
                "TLS certificate expires in {days_remaining} days (below minimum {min_days_remaining})"
            )
        },
    }
}
