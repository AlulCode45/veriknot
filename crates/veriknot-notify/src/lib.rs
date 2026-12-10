use anyhow::{anyhow, Result};
use async_trait::async_trait;
use lettre::message::header::ContentType;
use lettre::transport::smtp::authentication::Credentials;
use lettre::{AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::time::Duration;
use veriknot_core::RunStatus;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum AlertEventType {
    Failure,
    Recovery,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AlertPayload {
    pub flow_id: String,
    pub flow_name: String,
    pub run_id: String,
    pub event_type: AlertEventType,
    pub duration_ms: u64,
    pub summary: String,
}

/// Pluggable notification channel (Webhook, Discord, Telegram, Slack, Email).
#[async_trait]
pub trait Notifier: Send + Sync {
    fn channel_type(&self) -> &'static str;
    async fn send(&self, payload: &AlertPayload) -> Result<()>;
}

/// Evaluate anti-flaky alert state transition.
/// Returns `(new_consecutive_count, new_state, optional_event_to_emit)`.
pub fn evaluate_alert_transition(
    run_status: RunStatus,
    consecutive_count: i64,
    threshold: i64,
    last_state: &str,
) -> (i64, &'static str, Option<AlertEventType>) {
    let effective_threshold = threshold.max(1);
    match run_status {
        RunStatus::Passed => {
            if last_state == "ALERT_SENT" {
                (0, "PASS", Some(AlertEventType::Recovery))
            } else {
                (0, "PASS", None)
            }
        }
        RunStatus::Failed | RunStatus::Error => {
            let new_count = consecutive_count + 1;
            if last_state == "ALERT_SENT" {
                (new_count, "ALERT_SENT", None)
            } else if new_count >= effective_threshold {
                (new_count, "ALERT_SENT", Some(AlertEventType::Failure))
            } else {
                (new_count, "PENDING", None)
            }
        }
        RunStatus::Skipped => {
            let preserved = if last_state == "ALERT_SENT" {
                "ALERT_SENT"
            } else if last_state == "PENDING" {
                "PENDING"
            } else {
                "PASS"
            };
            (consecutive_count, preserved, None)
        }
    }
}

#[derive(Debug, Deserialize)]
pub struct WebhookConfig {
    pub url: String,
    #[serde(default)]
    pub headers: std::collections::HashMap<String, String>,
}

pub struct WebhookNotifier {
    config: WebhookConfig,
    client: reqwest::Client,
}

impl WebhookNotifier {
    pub fn new(config: WebhookConfig) -> Self {
        Self {
            config,
            client: reqwest::Client::builder()
                .timeout(Duration::from_secs(10))
                .build()
                .expect("reqwest client"),
        }
    }
}

#[async_trait]
impl Notifier for WebhookNotifier {
    fn channel_type(&self) -> &'static str {
        "webhook"
    }

    async fn send(&self, payload: &AlertPayload) -> Result<()> {
        let mut req = self.client.post(&self.config.url).json(payload);
        for (k, v) in &self.config.headers {
            req = req.header(k, v);
        }
        let resp = req.send().await?;
        if !resp.status().is_success() {
            return Err(anyhow!("Webhook returned status {}", resp.status()));
        }
        Ok(())
    }
}

#[derive(Debug, Deserialize)]
pub struct DiscordConfig {
    pub webhook_url: String,
}

pub struct DiscordNotifier {
    config: DiscordConfig,
    client: reqwest::Client,
}

impl DiscordNotifier {
    pub fn new(config: DiscordConfig) -> Self {
        Self {
            config,
            client: reqwest::Client::builder()
                .timeout(Duration::from_secs(10))
                .build()
                .expect("reqwest client"),
        }
    }
}

#[async_trait]
impl Notifier for DiscordNotifier {
    fn channel_type(&self) -> &'static str {
        "discord"
    }

    async fn send(&self, payload: &AlertPayload) -> Result<()> {
        let (title, color) = match payload.event_type {
            AlertEventType::Failure => (
                format!("[FAIL] VeriKnot: {}", payload.flow_name),
                0xEF4444_u32,
            ),
            AlertEventType::Recovery => (
                format!("[RECOVERED] VeriKnot: {}", payload.flow_name),
                0x10B981_u32,
            ),
        };
        let body = json!({
            "embeds": [{
                "title": title,
                "description": payload.summary,
                "color": color,
                "fields": [
                    { "name": "Flow ID", "value": payload.flow_id, "inline": true },
                    { "name": "Duration", "value": format!("{} ms", payload.duration_ms), "inline": true },
                    { "name": "Run ID", "value": payload.run_id, "inline": false }
                ]
            }]
        });
        let resp = self
            .client
            .post(&self.config.webhook_url)
            .json(&body)
            .send()
            .await?;
        if !resp.status().is_success() {
            return Err(anyhow!("Discord webhook returned status {}", resp.status()));
        }
        Ok(())
    }
}

#[derive(Debug, Deserialize)]
pub struct TelegramConfig {
    pub bot_token: String,
    pub chat_id: String,
    #[serde(default = "default_telegram_api_base")]
    pub api_base: String,
}

fn default_telegram_api_base() -> String {
    "https://api.telegram.org".to_string()
}

pub struct TelegramNotifier {
    config: TelegramConfig,
    client: reqwest::Client,
}

impl TelegramNotifier {
    pub fn new(config: TelegramConfig) -> Self {
        Self {
            config,
            client: reqwest::Client::builder()
                .timeout(Duration::from_secs(10))
                .build()
                .expect("reqwest client"),
        }
    }
}

#[async_trait]
impl Notifier for TelegramNotifier {
    fn channel_type(&self) -> &'static str {
        "telegram"
    }

    async fn send(&self, payload: &AlertPayload) -> Result<()> {
        let prefix = match payload.event_type {
            AlertEventType::Failure => "[FAIL]",
            AlertEventType::Recovery => "[RECOVERED]",
        };
        let text = format!(
            "{prefix} VeriKnot: {} ({})\nDuration: {} ms\nRun: {}\n{}",
            payload.flow_name, payload.flow_id, payload.duration_ms, payload.run_id, payload.summary
        );
        let url = format!(
            "{}/bot{}/sendMessage",
            self.config.api_base.trim_end_matches('/'),
            self.config.bot_token
        );
        let resp = self
            .client
            .post(&url)
            .json(&json!({
                "chat_id": self.config.chat_id,
                "text": text,
            }))
            .send()
            .await?;
        if !resp.status().is_success() {
            return Err(anyhow!("Telegram API returned status {}", resp.status()));
        }
        Ok(())
    }
}

#[derive(Debug, Deserialize)]
pub struct SlackConfig {
    pub webhook_url: String,
}

pub struct SlackNotifier {
    config: SlackConfig,
    client: reqwest::Client,
}

impl SlackNotifier {
    pub fn new(config: SlackConfig) -> Self {
        Self {
            config,
            client: reqwest::Client::builder()
                .timeout(Duration::from_secs(10))
                .build()
                .expect("reqwest client"),
        }
    }
}

#[async_trait]
impl Notifier for SlackNotifier {
    fn channel_type(&self) -> &'static str {
        "slack"
    }

    async fn send(&self, payload: &AlertPayload) -> Result<()> {
        let (prefix, color) = match payload.event_type {
            AlertEventType::Failure => ("FAIL", "#D6393B"),
            AlertEventType::Recovery => ("RECOVERED", "#1F9D55"),
        };
        let body = json!({
            "attachments": [{
                "color": color,
                "title": format!("[{prefix}] VeriKnot: {}", payload.flow_name),
                "text": payload.summary,
                "fields": [
                    { "title": "Flow ID", "value": payload.flow_id, "short": true },
                    { "title": "Duration", "value": format!("{} ms", payload.duration_ms), "short": true },
                    { "title": "Run ID", "value": payload.run_id, "short": false }
                ]
            }]
        });
        let resp = self
            .client
            .post(&self.config.webhook_url)
            .json(&body)
            .send()
            .await?;
        if !resp.status().is_success() {
            return Err(anyhow!("Slack webhook returned status {}", resp.status()));
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct EmailConfig {
    pub smtp_host: String,
    #[serde(default = "default_smtp_port")]
    pub smtp_port: u16,
    #[serde(default)]
    pub username: Option<String>,
    #[serde(default)]
    pub password: Option<String>,
    pub from: String,
    pub to: String,
    #[serde(default = "default_smtp_tls")]
    pub use_tls: bool,
}

fn default_smtp_port() -> u16 {
    587
}

fn default_smtp_tls() -> bool {
    true
}

pub struct EmailNotifier {
    config: EmailConfig,
}

impl EmailNotifier {
    pub fn new(config: EmailConfig) -> Self {
        Self { config }
    }

    pub fn build_message(&self, payload: &AlertPayload) -> Result<Message> {
        let prefix = match payload.event_type {
            AlertEventType::Failure => "FAIL",
            AlertEventType::Recovery => "RECOVERED",
        };
        let subject = format!("[{prefix}] VeriKnot: {}", payload.flow_name);
        let body = format!(
            "Flow: {} ({})\nEvent: {prefix}\nDuration: {} ms\nRun ID: {}\n\nDetails:\n{}\n",
            payload.flow_name, payload.flow_id, payload.duration_ms, payload.run_id, payload.summary
        );
        let msg = Message::builder()
            .from(self.config.from.parse()?)
            .to(self.config.to.parse()?)
            .subject(subject)
            .header(ContentType::TEXT_PLAIN)
            .body(body)?;
        Ok(msg)
    }
}

#[async_trait]
impl Notifier for EmailNotifier {
    fn channel_type(&self) -> &'static str {
        "email"
    }

    async fn send(&self, payload: &AlertPayload) -> Result<()> {
        let email = self.build_message(payload)?;
        let mut builder = if self.config.use_tls {
            AsyncSmtpTransport::<Tokio1Executor>::starttls_relay(&self.config.smtp_host)?
                .port(self.config.smtp_port)
        } else {
            AsyncSmtpTransport::<Tokio1Executor>::builder_dangerous(&self.config.smtp_host)
                .port(self.config.smtp_port)
        };

        if let (Some(user), Some(pass)) = (&self.config.username, &self.config.password) {
            if !user.is_empty() {
                builder = builder.credentials(Credentials::new(user.clone(), pass.clone()));
            }
        }

        let mailer = builder.timeout(Some(Duration::from_secs(10))).build();
        mailer.send(email).await?;
        Ok(())
    }
}

/// Construct a concrete `Notifier` from stored channel type and JSON configuration.
pub fn build_notifier(
    channel_type: &str,
    config_json: &serde_json::Value,
) -> Result<Box<dyn Notifier>> {
    match channel_type {
        "webhook" => {
            let cfg: WebhookConfig = serde_json::from_value(config_json.clone())?;
            Ok(Box::new(WebhookNotifier::new(cfg)))
        }
        "discord" => {
            let cfg: DiscordConfig = serde_json::from_value(config_json.clone())?;
            Ok(Box::new(DiscordNotifier::new(cfg)))
        }
        "telegram" => {
            let cfg: TelegramConfig = serde_json::from_value(config_json.clone())?;
            Ok(Box::new(TelegramNotifier::new(cfg)))
        }
        "slack" => {
            let cfg: SlackConfig = serde_json::from_value(config_json.clone())?;
            Ok(Box::new(SlackNotifier::new(cfg)))
        }
        "email" => {
            let cfg: EmailConfig = serde_json::from_value(config_json.clone())?;
            Ok(Box::new(EmailNotifier::new(cfg)))
        }
        other => Err(anyhow!("Unsupported alert channel type '{other}'")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{routing::post, Json, Router};
    use std::sync::{Arc, Mutex};
    use tokio::net::TcpListener;

    #[test]
    fn tc006_alert_state_machine_consecutive_and_recovery() {
        // Threshold = 3: fail #1 -> PENDING (no alert)
        let (c, s, ev) = evaluate_alert_transition(RunStatus::Failed, 0, 3, "PASS");
        assert_eq!((c, s, ev), (1, "PENDING", None));

        // Fail #2 -> PENDING (no alert)
        let (c, s, ev) = evaluate_alert_transition(RunStatus::Failed, c, 3, s);
        assert_eq!((c, s, ev), (2, "PENDING", None));

        // Fail #3 -> ALERT_SENT (emit Failure)
        let (c, s, ev) = evaluate_alert_transition(RunStatus::Failed, c, 3, s);
        assert_eq!((c, s, ev), (3, "ALERT_SENT", Some(AlertEventType::Failure)));

        // Fail #4 -> ALERT_SENT (dedup, no repeat alert)
        let (c, s, ev) = evaluate_alert_transition(RunStatus::Failed, c, 3, s);
        assert_eq!((c, s, ev), (4, "ALERT_SENT", None));

        // Pass -> PASS (emit Recovery)
        let (c, s, ev) = evaluate_alert_transition(RunStatus::Passed, c, 3, s);
        assert_eq!((c, s, ev), (0, "PASS", Some(AlertEventType::Recovery)));
    }

    #[tokio::test]
    async fn tc006b_webhook_discord_telegram_delivery() {
        let received: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
        let rec_w = received.clone();
        let rec_d = received.clone();
        let rec_t = received.clone();
        let rec_s = received.clone();

        let app = Router::new()
            .route(
                "/webhook",
                post(move |Json(v): Json<serde_json::Value>| {
                    let r = rec_w.clone();
                    async move {
                        r.lock().unwrap().push(format!("webhook:{}", v["flow_id"]));
                        "ok"
                    }
                }),
            )
            .route(
                "/discord",
                post(move |Json(v): Json<serde_json::Value>| {
                    let r = rec_d.clone();
                    async move {
                        r.lock()
                            .unwrap()
                            .push(format!("discord:{}", v["embeds"][0]["title"]));
                        "ok"
                    }
                }),
            )
            .route(
                "/botTOKEN/sendMessage",
                post(move |Json(v): Json<serde_json::Value>| {
                    let r = rec_t.clone();
                    async move {
                        r.lock()
                            .unwrap()
                            .push(format!("telegram:{}", v["chat_id"]));
                        "ok"
                    }
                }),
            )
            .route(
                "/slack",
                post(move |Json(v): Json<serde_json::Value>| {
                    let r = rec_s.clone();
                    async move {
                        r.lock()
                            .unwrap()
                            .push(format!("slack:{}", v["attachments"][0]["title"]));
                        "ok"
                    }
                }),
            );

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        let base = format!("http://{addr}");

        let payload = AlertPayload {
            flow_id: "checkout".into(),
            flow_name: "Checkout Flow".into(),
            run_id: "run-99".into(),
            event_type: AlertEventType::Failure,
            duration_ms: 350,
            summary: "status_code expected 200, got 500".into(),
        };

        let w = build_notifier("webhook", &json!({ "url": format!("{base}/webhook") })).unwrap();
        let d = build_notifier(
            "discord",
            &json!({ "webhook_url": format!("{base}/discord") }),
        )
        .unwrap();
        let t = build_notifier(
            "telegram",
            &json!({ "bot_token": "TOKEN", "chat_id": "12345", "api_base": base }),
        )
        .unwrap();

        let s = build_notifier("slack", &json!({ "webhook_url": format!("{base}/slack") })).unwrap();
        let email_notifier = EmailNotifier::new(EmailConfig {
            smtp_host: "smtp.example.com".into(),
            smtp_port: 587,
            username: Some("alerts@example.com".into()),
            password: Some("pw".into()),
            from: "VeriKnot <alerts@example.com>".into(),
            to: "oncall@example.com".into(),
            use_tls: true,
        });
        let email_msg = email_notifier.build_message(&payload).unwrap();
        assert_eq!(
            email_msg.headers().get_raw("Subject").unwrap(),
            "[FAIL] VeriKnot: Checkout Flow"
        );

        w.send(&payload).await.unwrap();
        d.send(&payload).await.unwrap();
        t.send(&payload).await.unwrap();
        s.send(&payload).await.unwrap();

        let msgs = received.lock().unwrap();
        assert_eq!(msgs.len(), 4);
        assert!(msgs[0].starts_with("webhook:"));
        assert!(msgs[1].starts_with("discord:"));
        assert!(msgs[2].starts_with("telegram:"));
        assert!(msgs[3].starts_with("slack:"));
    }
}
