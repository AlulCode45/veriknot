use crate::model::{ExtractRule, NodeOutput};
use regex::Regex;
use serde_json::Value;
use std::collections::HashMap;

/// Resolve a dot/bracket JSONPath expression such as `$.data.items[0].id` or `data.token`.
pub fn resolve_jsonpath<'a>(root: &'a Value, path: &str) -> Option<&'a Value> {
    let trimmed = path.trim();
    let rest = trimmed
        .strip_prefix("$.")
        .or_else(|| trimmed.strip_prefix('$'))
        .unwrap_or(trimmed);

    if rest.is_empty() {
        return Some(root);
    }

    let mut current = root;
    for segment in rest.split('.') {
        if segment.is_empty() {
            continue;
        }
        if let Some(bracket_idx) = segment.find('[') {
            let field = &segment[..bracket_idx];
            if !field.is_empty() {
                current = current.get(field)?;
            }
            let mut rem = &segment[bracket_idx..];
            while let Some(start) = rem.find('[') {
                let end = rem.find(']')?;
                let idx_str = &rem[start + 1..end];
                let idx: usize = idx_str.parse().ok()?;
                current = current.get(idx)?;
                rem = &rem[end + 1..];
            }
        } else {
            current = current.get(segment)?;
        }
    }

    Some(current)
}

/// Convert a JSON value into a compact string representation for variable extraction/comparison.
pub fn json_value_to_string(val: &Value) -> String {
    match val {
        Value::String(s) => s.clone(),
        Value::Null => "null".to_string(),
        other => other.to_string(),
    }
}

/// Extract named variables from a `NodeOutput` according to the node's `extract` rules.
pub fn extract_values(
    output: &NodeOutput,
    rules: &HashMap<String, ExtractRule>,
) -> HashMap<String, String> {
    let mut extracted = HashMap::new();
    for (name, rule) in rules {
        let value = match rule.kind.as_str() {
            "jsonpath" => output
                .body_json
                .as_ref()
                .and_then(|j| resolve_jsonpath(j, &rule.expr))
                .map(json_value_to_string),
            "regex" => Regex::new(&rule.expr).ok().and_then(|re| {
                re.captures(&output.body)
                    .and_then(|caps| caps.get(1).or_else(|| caps.get(0)))
                    .map(|m| m.as_str().to_string())
            }),
            "header" => {
                let target = rule.expr.to_ascii_lowercase();
                output
                    .headers
                    .iter()
                    .find(|(k, _)| k.to_ascii_lowercase() == target)
                    .map(|(_, v)| v.clone())
            }
            "status_code" => output.status_code.map(|c| c.to_string()),
            "exit_code" => output.exit_code.map(|c| c.to_string()),
            "stdout" => output.stdout.clone(),
            "stderr" => output.stderr.clone(),
            _ => None,
        };
        if let Some(v) = value {
            extracted.insert(name.clone(), v);
        }
    }
    extracted
}
