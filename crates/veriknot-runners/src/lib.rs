use anyhow::Result;
use async_trait::async_trait;
use serde_json::Value;
use veriknot_core::NodeSpec;

/// Trait implemented by all VeriKnot node execution runners (HTTP, CLI, future adapters).
#[async_trait]
pub trait NodeRunner: Send + Sync {
    fn node_type(&self) -> &'static str;
    async fn execute(&self, node: &NodeSpec) -> Result<Value>;
}
