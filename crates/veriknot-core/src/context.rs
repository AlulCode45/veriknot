use crate::model::NodeOutput;
use regex::Regex;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::OnceLock;

const SENSITIVE_HEADERS: &[&str] = &[
    "authorization",
    "cookie",
    "set-cookie",
    "x-api-key",
    "proxy-authorization",
];

/// Holds runtime state for a single flow execution: env, secrets, vars, and upstream node outputs.
#[derive(Debug, Clone, Default)]
pub struct ExecutionContext {
    pub env: HashMap<String, String>,
    pub secrets: HashMap<String, String>,
    pub vars: HashMap<String, String>,
    pub node_outputs: HashMap<String, NodeOutput>,
    pub extracted: HashMap<String, HashMap<String, String>>,
    pub last_node_id: Option<String>,
    pub trace_id: Option<String>,
    pub flow_id: Option<String>,
}

impl ExecutionContext {
    pub fn new(env: HashMap<String, String>, secrets: HashMap<String, String>) -> Self {
        Self {
            env,
            secrets,
            ..Default::default()
        }
    }

    /// Resolve a template string containing `{{...}}` placeholders.
    pub fn interpolate_str(&self, input: &str) -> String {
        static PLACEHOLDER_RE: OnceLock<Regex> = OnceLock::new();
        let re = PLACEHOLDER_RE.get_or_init(|| {
            Regex::new(r"\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}").expect("valid placeholder regex")
        });

        re.replace_all(input, |caps: &regex::Captures| {
            let key = &caps[1];
            self.resolve_key(key)
                .unwrap_or_else(|| caps[0].to_string())
        })
        .into_owned()
    }

    /// Recursively interpolate all string values inside a JSON value.
    pub fn interpolate_json(&self, val: &Value) -> Value {
        match val {
            Value::String(s) => Value::String(self.interpolate_str(s)),
            Value::Array(arr) => Value::Array(arr.iter().map(|v| self.interpolate_json(v)).collect()),
            Value::Object(map) => {
                let new_map = map
                    .iter()
                    .map(|(k, v)| (k.clone(), self.interpolate_json(v)))
                    .collect();
                Value::Object(new_map)
            }
            other => other.clone(),
        }
    }

    fn resolve_key(&self, key: &str) -> Option<String> {
        if let Some(rest) = key.strip_prefix("env.") {
            return self.env.get(rest).cloned();
        }
        if let Some(rest) = key
            .strip_prefix("secret.")
            .or_else(|| key.strip_prefix("secrets."))
        {
            return self.secrets.get(rest).cloned();
        }
        if let Some(rest) = key.strip_prefix("vars.") {
            return self.vars.get(rest).cloned();
        }
        if let Some(rest) = key
            .strip_prefix("nodes.")
            .or_else(|| key.strip_prefix("steps."))
        {
            let mut parts = rest.splitn(3, '.');
            let node_id = parts.next()?;
            let field = parts.next()?;
            let sub_path = parts.next();
            match field {
                "extract" => {
                    let var_name = sub_path?;
                    return self.extracted.get(node_id)?.get(var_name).cloned();
                }
                "status_code" => {
                    return self
                        .node_outputs
                        .get(node_id)?
                        .status_code
                        .map(|c| c.to_string());
                }
                "exit_code" => {
                    return self
                        .node_outputs
                        .get(node_id)?
                        .exit_code
                        .map(|c| c.to_string());
                }
                "stdout" => {
                    return self.node_outputs.get(node_id)?.stdout.clone();
                }
                "stderr" => {
                    return self.node_outputs.get(node_id)?.stderr.clone();
                }
                "body" => {
                    let out = self.node_outputs.get(node_id)?;
                    if let Some(path) = sub_path {
                        let json_val = out
                            .body_json
                            .clone()
                            .or_else(|| serde_json::from_str::<serde_json::Value>(&out.body).ok())?;
                        return resolve_dot_path(&json_val, path);
                    }
                    return Some(out.body.clone());
                }
                "latency_ms" => {
                    return Some(self.node_outputs.get(node_id)?.latency_ms.to_string());
                }
                _ => return None,
            }
        }
        // Fallback for bare {{var_name}} placeholders without a namespace prefix
        self.vars
            .get(key)
            .or_else(|| self.env.get(key))
            .or_else(|| self.secrets.get(key))
            .cloned()
    }

    /// Redact all active secret values and sensitive HTTP headers from a `NodeOutput`.
    pub fn redact_output(&self, output: &mut NodeOutput) {
        let redactor = Redactor::new(&self.secrets);
        output.body = redactor.redact_str(&output.body);
        if let Some(stdout) = &output.stdout {
            output.stdout = Some(redactor.redact_str(stdout));
        }
        if let Some(stderr) = &output.stderr {
            output.stderr = Some(redactor.redact_str(stderr));
        }
        if let Some(url) = &output.request_url {
            output.request_url = Some(redactor.redact_str(url));
        }
        for (k, v) in output.headers.iter_mut() {
            if is_sensitive_header(k) {
                *v = "[REDACTED]".to_string();
            } else {
                *v = redactor.redact_str(v);
            }
        }
        for (k, v) in output.request_headers.iter_mut() {
            if is_sensitive_header(k) {
                *v = "[REDACTED]".to_string();
            } else {
                *v = redactor.redact_str(v);
            }
        }
        if let Some(json) = &mut output.body_json {
            *json = redactor.redact_json(json);
        }
        for err in &mut output.console_errors {
            *err = redactor.redact_str(err);
        }
        for req in &mut output.failed_requests {
            *req = redactor.redact_str(req);
        }
    }

    /// Redact any active secret values from an arbitrary string.
    pub fn redact_str(&self, input: &str) -> String {
        Redactor::new(&self.secrets).redact_str(input)
    }
}

fn is_sensitive_header(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    SENSITIVE_HEADERS.contains(&lower.as_str())
}

/// Replaces any occurrence of active secret values with `[REDACTED]`.
pub struct Redactor<'a> {
    secrets: &'a HashMap<String, String>,
}

impl<'a> Redactor<'a> {
    pub fn new(secrets: &'a HashMap<String, String>) -> Self {
        Self { secrets }
    }

    pub fn redact_str(&self, input: &str) -> String {
        let mut out = input.to_string();
        for secret in self.secrets.values() {
            if !secret.is_empty() {
                out = out.replace(secret, "[REDACTED]");
            }
        }
        out
    }

    pub fn redact_json(&self, val: &Value) -> Value {
        match val {
            Value::String(s) => Value::String(self.redact_str(s)),
            Value::Array(arr) => Value::Array(arr.iter().map(|v| self.redact_json(v)).collect()),
            Value::Object(map) => Value::Object(
                map.iter()
                    .map(|(k, v)| (k.clone(), self.redact_json(v)))
                    .collect(),
            ),
            other => other.clone(),
        }
    }
}

fn resolve_dot_path(root: &serde_json::Value, path: &str) -> Option<String> {
    let mut current = root;
    for seg in path.split('.').filter(|s| !s.is_empty()) {
        if let Some(obj) = current.as_object() {
            current = obj.get(seg)?;
        } else if let Some(arr) = current.as_array() {
            let idx: usize = seg.parse().ok()?;
            current = arr.get(idx)?;
        } else {
            return None;
        }
    }
    Some(match current {
        serde_json::Value::String(s) => s.clone(),
        serde_json::Value::Null => "null".to_string(),
        other => other.to_string(),
    })
}
