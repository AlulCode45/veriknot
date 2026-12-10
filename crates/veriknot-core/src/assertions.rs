use crate::extract::{json_value_to_string, resolve_jsonpath};
use crate::model::{AssertionOutcome, AssertionRule, NodeOutput};
use regex::Regex;
use rhai::{Dynamic, Engine, Scope};
use serde_json::Value;

/// Evaluate a single assertion rule against a `NodeOutput`.
pub fn evaluate_assertion(output: &NodeOutput, rule: &AssertionRule) -> AssertionOutcome {
    let target_name = rule
        .target
        .clone()
        .unwrap_or_else(|| default_target(&rule.kind));

    match rule.kind.as_str() {
        "status_code" => eval_status_code(output, rule, &target_name),
        "exit_code" => eval_exit_code(output, rule, &target_name),
        "exact" => eval_exact(output, rule, &target_name),
        "contains" => eval_contains(output, rule, &target_name),
        "regex" => eval_regex(output, rule, &target_name),
        "jsonpath" => eval_jsonpath(output, rule, &target_name),
        "latency_ms" => eval_latency(output, rule, &target_name),
        "header" => eval_header(output, rule, &target_name),
        "json_schema" => eval_json_schema(output, rule, &target_name),
        "rhai" => eval_rhai(output, rule, &target_name),
        other => AssertionOutcome {
            rule_id: rule.id.clone(),
            assertion_type: other.to_string(),
            target: target_name,
            passed: false,
            expected: String::new(),
            actual: String::new(),
            message: format!("Unsupported assertion type '{other}'"),
        },
    }
}

fn default_target(kind: &str) -> String {
    match kind {
        "status_code" => "status".to_string(),
        "exit_code" => "exit_code".to_string(),
        "latency_ms" => "latency".to_string(),
        "header" => "headers".to_string(),
        "rhai" => "output".to_string(),
        _ => "body".to_string(),
    }
}

fn resolve_text_target(output: &NodeOutput, target: &str) -> Option<String> {
    if target == "body" {
        return Some(output.body.clone());
    }
    if target == "stdout" {
        return output.stdout.clone();
    }
    if target == "stderr" {
        return output.stderr.clone();
    }
    if target == "exit_code" {
        return output.exit_code.map(|c| c.to_string());
    }
    if target == "status" || target == "status_code" {
        return output.status_code.map(|c| c.to_string());
    }
    if target == "latency" || target == "latency_ms" {
        return Some(output.latency_ms.to_string());
    }
    if let Some(hdr) = target.strip_prefix("header.") {
        let hdr_lower = hdr.to_ascii_lowercase();
        return output
            .headers
            .iter()
            .find(|(k, _)| k.to_ascii_lowercase() == hdr_lower)
            .map(|(_, v)| v.clone());
    }
    None
}

fn expect_as_string(rule: &AssertionRule) -> String {
    match &rule.expect {
        Some(Value::String(s)) => s.clone(),
        Some(v) => v.to_string(),
        None => rule.pattern.clone().unwrap_or_default(),
    }
}

fn eval_status_code(output: &NodeOutput, rule: &AssertionRule, target: &str) -> AssertionOutcome {
    let actual_opt = output.status_code;
    let actual = actual_opt
        .map(|c| c.to_string())
        .unwrap_or_else(|| "none".to_string());
    let expected = expect_as_string(rule);

    let passed = match (&rule.expect, actual_opt) {
        (Some(Value::Number(n)), Some(code)) => n.as_u64() == Some(code as u64),
        (Some(Value::Array(arr)), Some(code)) => arr.iter().any(|v| v.as_u64() == Some(code as u64)),
        (Some(Value::String(s)), Some(code)) if s.ends_with("xx") => {
            if let Some(prefix) = s.strip_suffix("xx").and_then(|p| p.parse::<u16>().ok()) {
                code / 100 == prefix
            } else {
                false
            }
        }
        _ => false,
    };

    AssertionOutcome {
        rule_id: rule.id.clone(),
        assertion_type: "status_code".to_string(),
        target: target.to_string(),
        passed,
        expected: expected.clone(),
        actual: actual.clone(),
        message: if passed {
            format!("Status code {actual} matched {expected}")
        } else {
            format!("Expected status code {expected}, got {actual}")
        },
    }
}

fn eval_exact(output: &NodeOutput, rule: &AssertionRule, target: &str) -> AssertionOutcome {
    let expected = expect_as_string(rule);
    let actual = resolve_text_target(output, target).unwrap_or_default();
    let passed = actual == expected;

    AssertionOutcome {
        rule_id: rule.id.clone(),
        assertion_type: "exact".to_string(),
        target: target.to_string(),
        passed,
        expected: expected.clone(),
        actual: actual.clone(),
        message: if passed {
            format!("Target '{target}' matched exact value")
        } else {
            format!("Target '{target}' expected '{expected}', got '{actual}'")
        },
    }
}

fn eval_contains(output: &NodeOutput, rule: &AssertionRule, target: &str) -> AssertionOutcome {
    let expected = expect_as_string(rule);
    let actual = resolve_text_target(output, target).unwrap_or_default();
    let passed = actual.contains(&expected);

    AssertionOutcome {
        rule_id: rule.id.clone(),
        assertion_type: "contains".to_string(),
        target: target.to_string(),
        passed,
        expected: expected.clone(),
        actual: truncate_preview(&actual, 200),
        message: if passed {
            format!("Target '{target}' contains '{expected}'")
        } else {
            format!("Target '{target}' does not contain '{expected}'")
        },
    }
}

fn eval_regex(output: &NodeOutput, rule: &AssertionRule, target: &str) -> AssertionOutcome {
    let pattern = rule
        .pattern
        .clone()
        .or_else(|| rule.expect.as_ref().and_then(|v| v.as_str()).map(String::from))
        .unwrap_or_default();
    let actual = resolve_text_target(output, target).unwrap_or_default();

    match Regex::new(&pattern) {
        Ok(re) => {
            let passed = re.is_match(&actual);
            AssertionOutcome {
                rule_id: rule.id.clone(),
                assertion_type: "regex".to_string(),
                target: target.to_string(),
                passed,
                expected: pattern.clone(),
                actual: truncate_preview(&actual, 200),
                message: if passed {
                    format!("Target '{target}' matched regex /{pattern}/")
                } else {
                    format!("Target '{target}' did not match regex /{pattern}/")
                },
            }
        }
        Err(err) => AssertionOutcome {
            rule_id: rule.id.clone(),
            assertion_type: "regex".to_string(),
            target: target.to_string(),
            passed: false,
            expected: pattern,
            actual: truncate_preview(&actual, 200),
            message: format!("Invalid regex pattern: {err}"),
        },
    }
}

fn eval_jsonpath(output: &NodeOutput, rule: &AssertionRule, target: &str) -> AssertionOutcome {
    let path = rule.expr.clone().unwrap_or_else(|| target.to_string());
    let op = rule.operator.as_deref().unwrap_or("exists");
    let expected = expect_as_string(rule);

    let Some(json) = output.body_json.as_ref() else {
        return AssertionOutcome {
            rule_id: rule.id.clone(),
            assertion_type: "jsonpath".to_string(),
            target: path,
            passed: false,
            expected,
            actual: "non-JSON body".to_string(),
            message: "Response body is not valid JSON".to_string(),
        };
    };

    let found = resolve_jsonpath(json, &path);
    let actual = found
        .map(json_value_to_string)
        .unwrap_or_else(|| "missing".to_string());

    let passed = match (op, found, &rule.expect) {
        ("exists", Some(v), _) => !v.is_null(),
        ("eq", Some(v), Some(exp)) => values_equal(v, exp),
        ("neq", Some(v), Some(exp)) => !values_equal(v, exp),
        ("gt", Some(v), Some(exp)) => compare_f64(v, exp).is_some_and(|(a, b)| a > b),
        ("lt", Some(v), Some(exp)) => compare_f64(v, exp).is_some_and(|(a, b)| a < b),
        ("contains", Some(v), _) => json_value_to_string(v).contains(&expected),
        ("matches", Some(v), _) => {
            let pat = rule
                .pattern
                .as_deref()
                .or_else(|| rule.expect.as_ref().and_then(|e| e.as_str()))
                .unwrap_or_default();
            Regex::new(pat)
                .map(|re| re.is_match(&json_value_to_string(v)))
                .unwrap_or(false)
        }
        _ => false,
    };

    AssertionOutcome {
        rule_id: rule.id.clone(),
        assertion_type: "jsonpath".to_string(),
        target: path.clone(),
        passed,
        expected: if op == "exists" {
            "exists".to_string()
        } else {
            format!("{op} {expected}")
        },
        actual: actual.clone(),
        message: if passed {
            format!("JSONPath '{path}' passed ({op})")
        } else {
            format!("JSONPath '{path}' failed ({op}): got {actual}")
        },
    }
}

fn eval_latency(output: &NodeOutput, rule: &AssertionRule, target: &str) -> AssertionOutcome {
    let op = rule.operator.as_deref().unwrap_or("lt");
    let threshold = rule
        .expect
        .as_ref()
        .and_then(|v| v.as_u64())
        .unwrap_or(0);
    let actual = output.latency_ms;

    let passed = match op {
        "lt" => actual < threshold,
        "lte" => actual <= threshold,
        "gt" => actual > threshold,
        "gte" => actual >= threshold,
        "eq" => actual == threshold,
        _ => false,
    };

    AssertionOutcome {
        rule_id: rule.id.clone(),
        assertion_type: "latency_ms".to_string(),
        target: target.to_string(),
        passed,
        expected: format!("{op} {threshold} ms"),
        actual: format!("{actual} ms"),
        message: if passed {
            format!("Latency {actual} ms satisfied {op} {threshold} ms")
        } else {
            format!("Latency {actual} ms violated {op} {threshold} ms")
        },
    }
}

fn eval_header(output: &NodeOutput, rule: &AssertionRule, target: &str) -> AssertionOutcome {
    let header_name = target.strip_prefix("header.").unwrap_or(target);
    let header_lower = header_name.to_ascii_lowercase();
    let op = rule.operator.as_deref().unwrap_or("eq");
    let expected = expect_as_string(rule);

    let actual_opt = output
        .headers
        .iter()
        .find(|(k, _)| k.to_ascii_lowercase() == header_lower)
        .map(|(_, v)| v.clone());
    let actual = actual_opt.clone().unwrap_or_else(|| "missing".to_string());

    let passed = match (op, actual_opt.as_deref()) {
        ("exists", Some(_)) => true,
        ("eq", Some(v)) => v == expected,
        ("contains", Some(v)) => v.contains(&expected),
        ("matches", Some(v)) => Regex::new(&expected)
            .map(|re| re.is_match(v))
            .unwrap_or(false),
        _ => false,
    };

    AssertionOutcome {
        rule_id: rule.id.clone(),
        assertion_type: "header".to_string(),
        target: header_name.to_string(),
        passed,
        expected: if op == "exists" {
            "exists".to_string()
        } else {
            expected
        },
        actual: actual.clone(),
        message: if passed {
            format!("Header '{header_name}' passed ({op})")
        } else {
            format!("Header '{header_name}' failed ({op}): got {actual}")
        },
    }
}

fn eval_exit_code(output: &NodeOutput, rule: &AssertionRule, target: &str) -> AssertionOutcome {
    let actual_opt = output.exit_code;
    let actual = actual_opt
        .map(|c| c.to_string())
        .unwrap_or_else(|| "none".to_string());
    let expected = expect_as_string(rule);

    let passed = match (&rule.expect, actual_opt) {
        (Some(Value::Number(n)), Some(code)) => n.as_i64() == Some(code as i64),
        (Some(Value::Array(arr)), Some(code)) => arr.iter().any(|v| v.as_i64() == Some(code as i64)),
        _ => false,
    };

    AssertionOutcome {
        rule_id: rule.id.clone(),
        assertion_type: "exit_code".to_string(),
        target: target.to_string(),
        passed,
        expected: expected.clone(),
        actual: actual.clone(),
        message: if passed {
            format!("Exit code {actual} matched {expected}")
        } else {
            format!("Expected exit code {expected}, got {actual}")
        },
    }
}

fn eval_json_schema(output: &NodeOutput, rule: &AssertionRule, target: &str) -> AssertionOutcome {
    let Some(schema_val) = rule.expect.as_ref() else {
        return AssertionOutcome {
            rule_id: rule.id.clone(),
            assertion_type: "json_schema".to_string(),
            target: target.to_string(),
            passed: false,
            expected: "valid JSON schema".to_string(),
            actual: "missing schema".to_string(),
            message: "json_schema assertion requires 'expect' schema object".to_string(),
        };
    };

    let Some(instance) = output.body_json.as_ref() else {
        return AssertionOutcome {
            rule_id: rule.id.clone(),
            assertion_type: "json_schema".to_string(),
            target: target.to_string(),
            passed: false,
            expected: "JSON document matching schema".to_string(),
            actual: "non-JSON body".to_string(),
            message: "Response body is not valid JSON".to_string(),
        };
    };

    match jsonschema::validator_for(schema_val) {
        Ok(validator) => {
            let errors: Vec<String> = validator
                .iter_errors(instance)
                .take(3)
                .map(|e| e.to_string())
                .collect();
            let passed = errors.is_empty();
            AssertionOutcome {
                rule_id: rule.id.clone(),
                assertion_type: "json_schema".to_string(),
                target: target.to_string(),
                passed,
                expected: "matches JSON schema".to_string(),
                actual: if passed {
                    "valid".to_string()
                } else {
                    errors.join("; ")
                },
                message: if passed {
                    "JSON body matched schema".to_string()
                } else {
                    format!("Schema validation failed: {}", errors.join("; "))
                },
            }
        }
        Err(err) => AssertionOutcome {
            rule_id: rule.id.clone(),
            assertion_type: "json_schema".to_string(),
            target: target.to_string(),
            passed: false,
            expected: "valid JSON schema".to_string(),
            actual: "invalid schema".to_string(),
            message: format!("Invalid JSON schema: {err}"),
        },
    }
}

fn eval_rhai(output: &NodeOutput, rule: &AssertionRule, target: &str) -> AssertionOutcome {
    let expr = rule
        .expr
        .as_deref()
        .or_else(|| rule.expect.as_ref().and_then(|v| v.as_str()))
        .unwrap_or_default();

    let mut engine = Engine::new();
    engine.set_max_operations(10_000);
    engine.set_max_expr_depths(32, 32);
    engine.set_max_string_size(64 * 1024);

    let mut scope = Scope::new();
    scope.push_constant("status", output.status_code.map(|c| c as i64).unwrap_or(-1));
    scope.push_constant("exit_code", output.exit_code.map(|c| c as i64).unwrap_or(-1));
    scope.push_constant("latency_ms", output.latency_ms as i64);
    scope.push_constant("body", output.body.clone());
    scope.push_constant("stdout", output.stdout.clone().unwrap_or_default());
    scope.push_constant("stderr", output.stderr.clone().unwrap_or_default());
    let json_dyn = output
        .body_json
        .as_ref()
        .and_then(|j| rhai::serde::to_dynamic(j).ok())
        .unwrap_or(Dynamic::UNIT);
    scope.push_constant("json", json_dyn);

    match engine.eval_with_scope::<bool>(&mut scope, expr) {
        Ok(passed) => AssertionOutcome {
            rule_id: rule.id.clone(),
            assertion_type: "rhai".to_string(),
            target: target.to_string(),
            passed,
            expected: expr.to_string(),
            actual: passed.to_string(),
            message: if passed {
                "Rhai expression evaluated to true".to_string()
            } else {
                format!("Rhai expression '{expr}' evaluated to false")
            },
        },
        Err(err) => AssertionOutcome {
            rule_id: rule.id.clone(),
            assertion_type: "rhai".to_string(),
            target: target.to_string(),
            passed: false,
            expected: expr.to_string(),
            actual: "error".to_string(),
            message: format!("Rhai evaluation error: {err}"),
        },
    }
}

fn values_equal(a: &Value, b: &Value) -> bool {
    if a == b {
        return true;
    }
    match (a.as_f64(), b.as_f64()) {
        (Some(fa), Some(fb)) => (fa - fb).abs() < f64::EPSILON,
        _ => false,
    }
}

fn compare_f64(a: &Value, b: &Value) -> Option<(f64, f64)> {
    Some((a.as_f64()?, b.as_f64()?))
}

fn truncate_preview(s: &str, max_chars: usize) -> String {
    if s.chars().count() <= max_chars {
        s.to_string()
    } else {
        let prefix: String = s.chars().take(max_chars).collect();
        format!("{prefix}...")
    }
}
