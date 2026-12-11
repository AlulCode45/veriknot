use anyhow::{anyhow, Result};
use reqwest::Url;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};

/// Outbound network policy applied to nodes that open connections (`http_act`,
/// `graphql_act`, `ws_act`, and navigation in `browser_act`).
///
/// With `block_private` enabled, requests to loopback, private (RFC 1918), link-local
/// (including cloud metadata `169.254.169.254`), CGNAT, and unique-local addresses are rejected,
/// unless the host is listed in `allow_hosts`.
#[derive(Debug, Clone, Default)]
pub struct NetworkPolicy {
    pub block_private: bool,
    pub allow_hosts: Vec<String>,
}

impl NetworkPolicy {
    pub fn is_enforced(&self) -> bool {
        self.block_private
    }

    /// Validate a fully interpolated URL against the policy.
    pub async fn check_url(&self, raw: &str) -> Result<()> {
        if !self.block_private {
            return Ok(());
        }
        let url = Url::parse(raw.trim()).map_err(|e| anyhow!("Invalid URL '{raw}': {e}"))?;
        let host = url
            .host_str()
            .ok_or_else(|| anyhow!("URL '{raw}' has no host"))?
            .trim_matches(|c| c == '[' || c == ']')
            .to_ascii_lowercase();

        if self
            .allow_hosts
            .iter()
            .any(|h| h.trim().eq_ignore_ascii_case(&host))
        {
            return Ok(());
        }

        if let Ok(ip) = host.parse::<IpAddr>() {
            return reject_if_private(&host, ip);
        }

        if host == "localhost" || host.ends_with(".localhost") {
            return Err(blocked(&host, "loopback hostname"));
        }

        let port = url.port_or_known_default().unwrap_or(80);
        // A failed lookup is left to the actual request, which will report the DNS error itself.
        if let Ok(addrs) = tokio::net::lookup_host((host.as_str(), port)).await {
            for addr in addrs {
                reject_if_private(&host, addr.ip())?;
            }
        }
        Ok(())
    }
}

fn blocked(host: &str, reason: &str) -> anyhow::Error {
    anyhow!(
        "Request to '{host}' blocked by network policy ({reason}); add it to --allow-host to permit"
    )
}

fn reject_if_private(host: &str, ip: IpAddr) -> Result<()> {
    match private_reason(ip) {
        Some(reason) => Err(blocked(host, &format!("{ip} is {reason}"))),
        None => Ok(()),
    }
}

/// Returns a human-readable reason when `ip` is not a public unicast address.
pub fn private_reason(ip: IpAddr) -> Option<&'static str> {
    match ip {
        IpAddr::V4(v4) => private_reason_v4(v4),
        IpAddr::V6(v6) => private_reason_v6(v6),
    }
}

fn private_reason_v4(ip: Ipv4Addr) -> Option<&'static str> {
    let [a, b, _, _] = ip.octets();
    if ip.is_loopback() {
        Some("loopback")
    } else if ip.is_unspecified() {
        Some("unspecified")
    } else if ip.is_private() {
        Some("private")
    } else if ip.is_link_local() {
        Some("link-local")
    } else if a == 100 && (64..=127).contains(&b) {
        Some("carrier-grade NAT")
    } else if ip.is_broadcast() || ip.is_multicast() {
        Some("broadcast/multicast")
    } else {
        None
    }
}

fn private_reason_v6(ip: Ipv6Addr) -> Option<&'static str> {
    if let Some(v4) = ip.to_ipv4_mapped() {
        return private_reason_v4(v4);
    }
    let first = ip.segments()[0];
    if ip.is_loopback() {
        Some("loopback")
    } else if ip.is_unspecified() {
        Some("unspecified")
    } else if ip.is_multicast() {
        Some("multicast")
    } else if first & 0xfe00 == 0xfc00 {
        Some("unique-local")
    } else if first & 0xffc0 == 0xfe80 {
        Some("link-local")
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_private_and_public_addresses() {
        for private in [
            "127.0.0.1",
            "10.1.2.3",
            "172.16.0.5",
            "192.168.1.10",
            "169.254.169.254",
            "100.64.0.1",
            "0.0.0.0",
            "::1",
            "fd00::1",
            "fe80::1",
            "::ffff:10.0.0.1",
        ] {
            assert!(
                private_reason(private.parse().unwrap()).is_some(),
                "{private} should be blocked"
            );
        }
        for public in ["8.8.8.8", "1.1.1.1", "172.32.0.1", "2606:4700:4700::1111"] {
            assert!(
                private_reason(public.parse().unwrap()).is_none(),
                "{public} should be allowed"
            );
        }
    }

    #[tokio::test]
    async fn executor_blocks_private_targets_unless_allowlisted() {
        use crate::FlowExecutor;
        use axum::{routing::get, Router};
        use std::collections::HashMap;
        use tokio::net::TcpListener;
        use veriknot_core::{parse_flow_yaml, RunStatus};

        let app = Router::new().route("/ping", get(|| async { "pong" }));
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });

        let yaml = format!(
            r#"
schema_version: 1
id: policy-check
name: "Policy"
nodes:
  - id: ping
    type: http_act
    config:
      url: "http://{addr}/ping"
    assertions:
      - type: status_code
        expect: 200
edges: []
"#
        );
        let flow = parse_flow_yaml(&yaml).unwrap();

        let open = FlowExecutor::new();
        let ok = open
            .execute(&flow, HashMap::new(), HashMap::new())
            .await
            .unwrap();
        assert_eq!(ok.status, RunStatus::Passed);

        let strict = FlowExecutor::with_policy(
            true,
            NetworkPolicy {
                block_private: true,
                allow_hosts: Vec::new(),
            },
        );
        let denied = strict
            .execute(&flow, HashMap::new(), HashMap::new())
            .await
            .unwrap();
        assert_eq!(denied.status, RunStatus::Failed);
        assert_eq!(denied.nodes[0].status, RunStatus::Error);
        assert!(denied.nodes[0]
            .error
            .as_deref()
            .unwrap()
            .contains("blocked by network policy"));

        let allowed = FlowExecutor::with_policy(
            true,
            NetworkPolicy {
                block_private: true,
                allow_hosts: vec!["127.0.0.1".to_string()],
            },
        );
        let passed = allowed
            .execute(&flow, HashMap::new(), HashMap::new())
            .await
            .unwrap();
        assert_eq!(passed.status, RunStatus::Passed);
    }

    #[tokio::test]
    async fn check_url_honours_allowlist_and_toggle() {
        let off = NetworkPolicy::default();
        assert!(off.check_url("http://127.0.0.1:8080/x").await.is_ok());

        let on = NetworkPolicy {
            block_private: true,
            allow_hosts: vec!["10.0.0.5".to_string()],
        };
        assert!(on.check_url("http://127.0.0.1:8080/x").await.is_err());
        assert!(on.check_url("http://localhost/x").await.is_err());
        assert!(on.check_url("ws://[::1]:9000/ws").await.is_err());
        assert!(on.check_url("http://169.254.169.254/latest/meta-data").await.is_err());
        assert!(on.check_url("http://10.0.0.5/health").await.is_ok());
        assert!(on.check_url("http://8.8.8.8/").await.is_ok());
    }
}
