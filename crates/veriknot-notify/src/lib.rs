use anyhow::Result;
use async_trait::async_trait;

/// Pluggable notification channel (Webhook, Discord, Telegram, Slack, Email).
#[async_trait]
pub trait Notifier: Send + Sync {
    fn channel_type(&self) -> &'static str;
    async fn send(&self, title: &str, body: &str) -> Result<()>;
}
