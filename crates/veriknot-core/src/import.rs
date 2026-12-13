use crate::model::{
    AaaRole, AssertionRule, CoreError, EdgeSpec, FlowSpec, NodePosition, NodeSpec,
};
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};

/// Import a cURL command (single or multi-line) into a validated `FlowSpec`.
pub fn import_curl(input: &str) -> Result<FlowSpec, CoreError> {
    let tokens = split_shell_tokens(input)?;
    if tokens.is_empty() {
        return Err(CoreError::ImportError("Empty cURL command".to_string()));
    }

    let mut idx = 0;
    if tokens[0].eq_ignore_ascii_case("curl") {
        idx = 1;
    }

    let mut method: Option<String> = None;
    let mut url: Option<String> = None;
    let mut headers: Map<String, Value> = Map::new();
    let mut data_parts: Vec<String> = Vec::new();
    let mut follow_redirects = false;

    while idx < tokens.len() {
        let tok = &tokens[idx];
        if tok == "-X" || tok == "--request" {
            idx += 1;
            let val = tokens
                .get(idx)
                .ok_or_else(|| CoreError::ImportError("Missing method after -X".to_string()))?;
            method = Some(val.trim().to_ascii_uppercase());
        } else if let Some(val) = tok.strip_prefix("--request=") {
            method = Some(val.trim().to_ascii_uppercase());
        } else if let Some(val) = tok.strip_prefix("-X").filter(|s| !s.is_empty()) {
            method = Some(val.trim().to_ascii_uppercase());
        } else if tok == "-H" || tok == "--header" {
            idx += 1;
            let raw_hdr = tokens
                .get(idx)
                .ok_or_else(|| CoreError::ImportError("Missing header after -H".to_string()))?;
            insert_header(&mut headers, raw_hdr);
        } else if let Some(raw_hdr) = tok.strip_prefix("--header=") {
            insert_header(&mut headers, raw_hdr);
        } else if matches!(
            tok.as_str(),
            "-d" | "--data" | "--data-raw" | "--data-binary" | "--data-urlencode"
        ) {
            idx += 1;
            let d = tokens
                .get(idx)
                .ok_or_else(|| CoreError::ImportError(format!("Missing payload after {tok}")))?;
            data_parts.push(d.clone());
        } else if let Some(d) = tok
            .strip_prefix("--data=")
            .or_else(|| tok.strip_prefix("--data-raw="))
            .or_else(|| tok.strip_prefix("--data-binary="))
        {
            data_parts.push(d.to_string());
        } else if tok == "-A" || tok == "--user-agent" {
            idx += 1;
            if let Some(ua) = tokens.get(idx) {
                headers.insert("User-Agent".to_string(), Value::String(ua.clone()));
            }
        } else if tok == "--url" {
            idx += 1;
            if let Some(u) = tokens.get(idx) {
                url = Some(u.clone());
            }
        } else if let Some(u) = tok.strip_prefix("--url=") {
            url = Some(u.to_string());
        } else if tok == "-L" || tok == "--location" {
            follow_redirects = true;
        } else if !tok.starts_with('-')
            && (tok.starts_with("http://") || tok.starts_with("https://") || url.is_none())
        {
            url = Some(tok.clone());
        }
        idx += 1;
    }

    let target_url = url.ok_or_else(|| {
        CoreError::ImportError("No target URL found in cURL command".to_string())
    })?;
    let final_method = method.unwrap_or_else(|| {
        if data_parts.is_empty() {
            "GET".to_string()
        } else {
            "POST".to_string()
        }
    });

    let mut cfg = Map::new();
    cfg.insert("method".to_string(), Value::String(final_method.clone()));
    cfg.insert("url".to_string(), Value::String(target_url.clone()));
    if !headers.is_empty() {
        cfg.insert("headers".to_string(), Value::Object(headers));
    }
    if follow_redirects {
        cfg.insert("follow_redirects".to_string(), Value::Bool(true));
    }
    if !data_parts.is_empty() {
        let joined = data_parts.join("&");
        if let Ok(parsed_json) = serde_json::from_str::<Value>(&joined) {
            cfg.insert("body_json".to_string(), parsed_json);
        } else {
            cfg.insert("body_raw".to_string(), Value::String(joined));
        }
    }
    cfg.insert("timeout_ms".to_string(), json!(15000));

    let slug = slugify(&target_url);
    let flow_id = if slug.is_empty() {
        "imported-curl".to_string()
    } else {
        format!("curl-{slug}")
    };

    Ok(FlowSpec {
        schema_version: 1,
        id: flow_id,
        name: format!("{final_method} {target_url}"),
        description: Some("Imported from cURL command".to_string()),
        schedule: None,
        retry_policy: None,
        nodes: vec![NodeSpec {
            id: "request_1".to_string(),
            name: Some(format!("{final_method} Request")),
            node_type: "http_act".to_string(),
            aaa_role: Some(AaaRole::ActAssert),
            teardown: false,
            position: NodePosition { x: 140.0, y: 140.0 },
            config: Value::Object(cfg),
            extract: HashMap::new(),
            assertions: vec![AssertionRule {
                id: None,
                kind: "status_code".to_string(),
                target: None,
                operator: None,
                expect: Some(json!(200)),
                pattern: None,
                expr: None,
            }],
        }],
        edges: Vec::new(),
    })
}

/// Import an OpenAPI 3.x (YAML or JSON) specification into a chained `FlowSpec`.
pub fn import_openapi(input: &str, max_endpoints: usize) -> Result<FlowSpec, CoreError> {
    let doc: Value = serde_yaml::from_str(input)?;
    let paths = doc
        .get("paths")
        .and_then(|v| v.as_object())
        .ok_or_else(|| {
            CoreError::ImportError("OpenAPI document is missing a 'paths' object".to_string())
        })?;
    if paths.is_empty() {
        return Err(CoreError::ImportError(
            "OpenAPI 'paths' object is empty".to_string(),
        ));
    }

    let title = doc
        .get("info")
        .and_then(|i| i.get("title"))
        .and_then(|t| t.as_str())
        .unwrap_or("Imported OpenAPI Flow")
        .to_string();

    let server_url = doc
        .get("servers")
        .and_then(|s| s.as_array())
        .and_then(|arr| arr.first())
        .and_then(|first| first.get("url"))
        .and_then(|u| u.as_str())
        .unwrap_or("https://api.example.com")
        .trim_end_matches('/')
        .to_string();

    let cap = max_endpoints.clamp(1, 50);
    let mut nodes = vec![NodeSpec {
        id: "setup_base_url".to_string(),
        name: Some("Base URL".to_string()),
        node_type: "arrange".to_string(),
        aaa_role: Some(AaaRole::Arrange),
        teardown: false,
        position: NodePosition { x: 80.0, y: 140.0 },
        config: json!({
            "vars": {
                "base_url": server_url
            }
        }),
        extract: HashMap::new(),
        assertions: Vec::new(),
    }];
    let mut edges = Vec::new();
    let mut used_ids: HashSet<String> = HashSet::from(["setup_base_url".to_string()]);
    let mut prev_id = "setup_base_url".to_string();
    let mut count = 0usize;

    const METHODS: &[&str] = &["get", "post", "put", "patch", "delete", "head"];

    'outer: for (raw_path, item) in paths {
        let Some(item_obj) = item.as_object() else {
            continue;
        };
        for &m in METHODS {
            let Some(op) = item_obj.get(m) else {
                continue;
            };
            if count >= cap {
                break 'outer;
            }
            count += 1;

            let upper_method = m.to_ascii_uppercase();
            let base_slug = slugify(&format!("{m}_{raw_path}"));
            let mut node_id = if base_slug.is_empty() {
                format!("step_{count}")
            } else {
                base_slug
            };
            let mut suffix = 2usize;
            while used_ids.contains(&node_id) {
                node_id = format!("{}_{}", node_id.trim_end_matches('_'), suffix);
                suffix += 1;
            }
            used_ids.insert(node_id.clone());

            let normalized_path = normalize_openapi_path(raw_path);
            let full_url = format!("{{{{vars.base_url}}}}{normalized_path}");
            let summary = op
                .get("summary")
                .and_then(|v| v.as_str())
                .map(String::from)
                .unwrap_or_else(|| format!("{upper_method} {raw_path}"));

            let mut cfg = Map::new();
            cfg.insert("method".to_string(), Value::String(upper_method));
            cfg.insert("url".to_string(), Value::String(full_url));
            cfg.insert("timeout_ms".to_string(), json!(15000));

            if let Some(sample_body) = extract_sample_request_body(op) {
                cfg.insert("body_json".to_string(), sample_body);
                cfg.insert(
                    "headers".to_string(),
                    json!({ "Content-Type": "application/json" }),
                );
            }

            let expected_status = extract_expected_status(op);
            let col = (count % 4) as f64;
            let row = (count / 4) as f64;
            nodes.push(NodeSpec {
                id: node_id.clone(),
                name: Some(summary),
                node_type: "http_act".to_string(),
                aaa_role: Some(AaaRole::ActAssert),
                teardown: false,
            position: NodePosition {
                    x: 420.0 + col * 340.0,
                    y: 140.0 + row * 170.0,
                },
                config: Value::Object(cfg),
                extract: HashMap::new(),
                assertions: vec![AssertionRule {
                    id: None,
                    kind: "status_code".to_string(),
                    target: None,
                    operator: None,
                    expect: Some(json!(expected_status)),
                    pattern: None,
                    expr: None,
                }],
            });

            edges.push(EdgeSpec {
                id: None,
                from: prev_id.clone(),
                source_port: "always".to_string(),
                to: node_id.clone(),
            });
            prev_id = node_id;
        }
    }

    if count == 0 {
        return Err(CoreError::ImportError(
            "No HTTP operations found in OpenAPI 'paths'".to_string(),
        ));
    }

    let id_slug = slugify(&title);
    let flow_id = if id_slug.is_empty() {
        "openapi-imported".to_string()
    } else {
        format!("openapi-{id_slug}")
    };

    Ok(FlowSpec {
        schema_version: 1,
        id: flow_id,
        name: title,
        description: Some(format!("Imported from OpenAPI ({count} endpoints)")),
        schedule: None,
        retry_policy: None,
        nodes,
        edges,
    })
}

fn insert_header(headers: &mut Map<String, Value>, raw: &str) {
    if let Some((k, v)) = raw.split_once(':') {
        let key = k.trim();
        let val = v.trim();
        if !key.is_empty() {
            headers.insert(key.to_string(), Value::String(val.to_string()));
        }
    }
}

fn normalize_openapi_path(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut chars = raw.chars().peekable();
    while let Some(ch) = chars.next() {
        if ch == '{' {
            let mut param = String::new();
            for inner in chars.by_ref() {
                if inner == '}' {
                    break;
                }
                param.push(inner);
            }
            if !param.is_empty() {
                out.push_str("{{vars.");
                out.push_str(&param);
                out.push_str("}}");
            }
        } else {
            out.push(ch);
        }
    }
    if out.starts_with('/') {
        out
    } else {
        format!("/{out}")
    }
}

fn extract_expected_status(op: &Value) -> u64 {
    if let Some(responses) = op.get("responses").and_then(|r| r.as_object()) {
        for key in responses.keys() {
            if let Ok(code) = key.parse::<u64>() {
                if (200..300).contains(&code) {
                    return code;
                }
            }
        }
    }
    200
}

fn extract_sample_request_body(op: &Value) -> Option<Value> {
    let json_content = op
        .get("requestBody")?
        .get("content")?
        .get("application/json")?;
    if let Some(example) = json_content.get("example") {
        return Some(example.clone());
    }
    let schema = json_content.get("schema")?;
    if let Some(example) = schema.get("example") {
        return Some(example.clone());
    }
    let props = schema.get("properties")?.as_object()?;
    let mut obj = Map::new();
    for (k, prop) in props {
        let sample = match prop.get("type").and_then(|t| t.as_str()) {
            Some("integer") | Some("number") => json!(1),
            Some("boolean") => json!(true),
            Some("array") => json!([]),
            Some("object") => json!({}),
            _ => prop
                .get("example")
                .cloned()
                .unwrap_or_else(|| json!("sample")),
        };
        obj.insert(k.clone(), sample);
    }
    Some(Value::Object(obj))
}

fn slugify(raw: &str) -> String {
    let stripped = raw
        .trim_start_matches("https://")
        .trim_start_matches("http://");
    let mut out = String::new();
    let mut last_dash = false;
    for ch in stripped.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            last_dash = false;
        } else if !last_dash && !out.is_empty() {
            out.push('-');
            last_dash = true;
        }
        if out.len() >= 40 {
            break;
        }
    }
    out.trim_matches('-').to_string()
}

fn split_shell_tokens(input: &str) -> Result<Vec<String>, CoreError> {
    let normalized = input.replace("\\\r\n", " ").replace("\\\n", " ");
    let mut tokens = Vec::new();
    let mut current = String::new();
    let mut in_token = false;
    let mut chars = normalized.chars().peekable();

    while let Some(ch) = chars.next() {
        match ch {
            '\'' => {
                in_token = true;
                for inner in chars.by_ref() {
                    if inner == '\'' {
                        break;
                    }
                    current.push(inner);
                }
            }
            '"' => {
                in_token = true;
                while let Some(inner) = chars.next() {
                    if inner == '"' {
                        break;
                    }
                    if inner == '\\' {
                        if let Some(esc) = chars.next() {
                            current.push(esc);
                        }
                    } else {
                        current.push(inner);
                    }
                }
            }
            '\\' => {
                in_token = true;
                if let Some(esc) = chars.next() {
                    current.push(esc);
                }
            }
            c if c.is_whitespace() => {
                if in_token {
                    tokens.push(std::mem::take(&mut current));
                    in_token = false;
                }
            }
            c => {
                in_token = true;
                current.push(c);
            }
        }
    }

    if in_token {
        tokens.push(current);
    }

    Ok(tokens)
}

fn is_secret_header(name: &str) -> bool {
    matches!(
        name.trim().to_ascii_lowercase().as_str(),
        "authorization" | "x-api-key" | "x-auth-token" | "cookie" | "set-cookie" | "proxy-authorization"
    )
}

fn convert_postman_vars(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut rest = raw;
    while let Some(start) = rest.find("{{") {
        out.push_str(&rest[..start]);
        let after_open = &rest[start + 2..];
        if let Some(end) = after_open.find("}}") {
            let inner = after_open[..end].trim();
            if inner.starts_with("vars.")
                || inner.starts_with("env.")
                || inner.starts_with("secret.")
                || inner.starts_with("secrets.")
                || inner.starts_with("nodes.")
            {
                out.push_str("{{");
                out.push_str(inner);
                out.push_str("}}");
            } else {
                out.push_str("{{vars.");
                out.push_str(inner);
                out.push_str("}}");
            }
            rest = &after_open[end + 2..];
        } else {
            out.push_str("{{");
            rest = after_open;
        }
    }
    out.push_str(rest);
    out
}

fn sanitize_header_value(name: &str, raw_value: &str) -> String {
    if is_secret_header(name) && !raw_value.contains("{{") {
        let lower_name = name.trim().to_ascii_lowercase();
        let lower_val = raw_value.trim().to_ascii_lowercase();
        if lower_name == "authorization" && lower_val.starts_with("bearer ") {
            return "Bearer {{secrets.API_TOKEN}}".to_string();
        }
        if lower_name == "authorization" && lower_val.starts_with("basic ") {
            return "Basic {{secrets.BASIC_AUTH}}".to_string();
        }
        let key = lower_name.to_ascii_uppercase().replace('-', "_");
        return format!("{{{{secrets.{key}}}}}");
    }
    convert_postman_vars(raw_value)
}

fn apply_body_to_config(cfg: &mut Map<String, Value>, raw_body: &str) {
    let trimmed = raw_body.trim();
    if trimmed.is_empty() {
        return;
    }
    let converted = convert_postman_vars(trimmed);
    if let Ok(parsed) = serde_json::from_str::<Value>(&converted) {
        cfg.insert("body_json".to_string(), parsed);
    } else {
        cfg.insert("body_raw".to_string(), Value::String(converted));
    }
}

fn collect_postman_items<'a>(items: &'a [Value], out: &mut Vec<&'a Value>) {
    for item in items {
        if item.get("request").is_some() {
            out.push(item);
        }
        if let Some(children) = item.get("item").and_then(|v| v.as_array()) {
            collect_postman_items(children, out);
        }
    }
}

fn extract_postman_url(url_val: &Value) -> String {
    match url_val {
        Value::String(s) => convert_postman_vars(s),
        Value::Object(map) => {
            if let Some(raw) = map.get("raw").and_then(|v| v.as_str()) {
                return convert_postman_vars(raw);
            }
            let protocol = map
                .get("protocol")
                .and_then(|v| v.as_str())
                .unwrap_or("https");
            let host = map
                .get("host")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|x| x.as_str())
                        .collect::<Vec<_>>()
                        .join(".")
                })
                .unwrap_or_default();
            let path = map
                .get("path")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|x| x.as_str())
                        .collect::<Vec<_>>()
                        .join("/")
                })
                .unwrap_or_default();
            convert_postman_vars(&format!("{protocol}://{host}/{path}"))
        }
        _ => String::new(),
    }
}

fn extract_postman_expected_status(item: &Value) -> u64 {
    if let Some(events) = item.get("event").and_then(|v| v.as_array()) {
        for ev in events {
            if ev.get("listen").and_then(|v| v.as_str()) == Some("test") {
                if let Some(lines) = ev
                    .get("script")
                    .and_then(|s| s.get("exec"))
                    .and_then(|e| e.as_array())
                {
                    let joined = lines
                        .iter()
                        .filter_map(|l| l.as_str())
                        .collect::<Vec<_>>()
                        .join("\n");
                    for code in [201u64, 204, 200, 202] {
                        if joined.contains(&code.to_string()) {
                            return code;
                        }
                    }
                }
            }
        }
    }
    200
}

/// Convert a Postman Collection v2.1 JSON string into a `FlowSpec`.
pub fn import_postman(input: &str) -> Result<FlowSpec, CoreError> {
    let root: Value = serde_json::from_str(input)
        .map_err(|e| CoreError::ImportError(format!("Invalid Postman JSON: {e}")))?;

    let title = root
        .get("info")
        .and_then(|i| i.get("name"))
        .and_then(|n| n.as_str())
        .unwrap_or("Postman Collection")
        .to_string();

    let mut nodes = Vec::new();
    let mut edges = Vec::new();
    let mut prev_id: Option<String> = None;

    // Collection-level variables -> Arrange node
    if let Some(vars) = root.get("variable").and_then(|v| v.as_array()) {
        let mut vars_map = Map::new();
        for v in vars {
            if let Some(key) = v.get("key").and_then(|k| k.as_str()) {
                let val = v.get("value").and_then(|x| x.as_str()).unwrap_or("");
                if !key.trim().is_empty() {
                    let safe_val = if is_secret_header(key) || key.to_ascii_lowercase().contains("token") || key.to_ascii_lowercase().contains("password") {
                        format!("{{{{secrets.{}}}}}", key.trim().to_ascii_uppercase())
                    } else {
                        val.to_string()
                    };
                    vars_map.insert(key.trim().to_string(), Value::String(safe_val));
                }
            }
        }
        if !vars_map.is_empty() {
            nodes.push(NodeSpec {
                id: "setup_vars".to_string(),
                name: Some("Collection Variables".to_string()),
                node_type: "arrange".to_string(),
                aaa_role: Some(AaaRole::Arrange),
                teardown: false,
                position: NodePosition { x: 80.0, y: 140.0 },
                config: json!({ "vars": vars_map }),
                extract: HashMap::new(),
                assertions: Vec::new(),
            });
            prev_id = Some("setup_vars".to_string());
        }
    }

    let items_arr = root
        .get("item")
        .and_then(|v| v.as_array())
        .ok_or_else(|| CoreError::ImportError("Postman collection missing 'item' array".into()))?;
    let mut flat_items = Vec::new();
    collect_postman_items(items_arr, &mut flat_items);
    if flat_items.is_empty() {
        return Err(CoreError::ImportError(
            "Postman collection contains no request items".into(),
        ));
    }

    for (idx, item) in flat_items.iter().enumerate() {
        let req = &item["request"];
        let method = req
            .get("method")
            .and_then(|m| m.as_str())
            .unwrap_or("GET")
            .to_ascii_uppercase();
        let url = req
            .get("url")
            .map(extract_postman_url)
            .unwrap_or_default();
        if url.is_empty() {
            continue;
        }

        let mut headers_map = Map::new();
        if let Some(hdrs) = req.get("header").and_then(|h| h.as_array()) {
            for h in hdrs {
                if h.get("disabled").and_then(|d| d.as_bool()) == Some(true) {
                    continue;
                }
                if let Some(k) = h.get("key").and_then(|v| v.as_str()) {
                    let v = h.get("value").and_then(|v| v.as_str()).unwrap_or("");
                    if !k.trim().is_empty() {
                        headers_map.insert(
                            k.trim().to_string(),
                            Value::String(sanitize_header_value(k, v)),
                        );
                    }
                }
            }
        }

        // Convert Postman auth block into redacted header placeholders
        if let Some(auth) = req.get("auth").or_else(|| root.get("auth")) {
            let auth_type = auth.get("type").and_then(|t| t.as_str()).unwrap_or("");
            match auth_type {
                "bearer" => {
                    headers_map
                        .entry("Authorization".to_string())
                        .or_insert_with(|| Value::String("Bearer {{secrets.API_TOKEN}}".to_string()));
                }
                "basic" => {
                    headers_map
                        .entry("Authorization".to_string())
                        .or_insert_with(|| Value::String("Basic {{secrets.BASIC_AUTH}}".to_string()));
                }
                "apikey" => {
                    headers_map
                        .entry("X-API-Key".to_string())
                        .or_insert_with(|| Value::String("{{secrets.X_API_KEY}}".to_string()));
                }
                _ => {}
            }
        }

        let mut cfg = Map::new();
        cfg.insert("method".to_string(), Value::String(method.clone()));
        cfg.insert("url".to_string(), Value::String(url));
        if !headers_map.is_empty() {
            cfg.insert("headers".to_string(), Value::Object(headers_map));
        }

        if let Some(body) = req.get("body") {
            let mode = body.get("mode").and_then(|m| m.as_str()).unwrap_or("raw");
            if mode == "raw" {
                if let Some(raw) = body.get("raw").and_then(|r| r.as_str()) {
                    apply_body_to_config(&mut cfg, raw);
                }
            }
        }

        let name = item
            .get("name")
            .and_then(|n| n.as_str())
            .unwrap_or("Request")
            .to_string();
        let node_id = format!("req_{}_{}", idx + 1, slugify(&name).replace('-', "_"));
        let expected_status = extract_postman_expected_status(item);

        nodes.push(NodeSpec {
            id: node_id.clone(),
            name: Some(name),
            node_type: "http_act".to_string(),
            aaa_role: Some(AaaRole::ActAssert),
            teardown: false,
            position: NodePosition {
                x: 80.0 + ((nodes.len() as f64) * 340.0),
                y: 140.0,
            },
            config: Value::Object(cfg),
            extract: HashMap::new(),
            assertions: vec![AssertionRule {
                id: None,
                kind: "status_code".to_string(),
                target: None,
                operator: Some("eq".to_string()),
                expect: Some(json!(expected_status)),
                pattern: None,
                expr: None,
            }],
        });

        if let Some(prev) = prev_id.take() {
            edges.push(EdgeSpec {
                id: None,
                from: prev,
                source_port: "pass".to_string(),
                to: node_id.clone(),
            });
        }
        prev_id = Some(node_id);
    }

    if nodes.is_empty() {
        return Err(CoreError::ImportError(
            "No valid HTTP requests found in Postman collection".into(),
        ));
    }

    let flow_id = format!("postman-{}", slugify(&title));
    Ok(FlowSpec {
        schema_version: 1,
        id: flow_id,
        name: title,
        description: Some("Imported from Postman Collection v2.1".to_string()),
        schedule: None,
        retry_policy: None,
        nodes,
        edges,
    })
}

fn is_static_har_entry(entry: &Value, url: &str) -> bool {
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return true;
    }
    if let Some(rtype) = entry.get("_resourceType").and_then(|v| v.as_str()) {
        let lower = rtype.to_ascii_lowercase();
        if matches!(
            lower.as_str(),
            "image" | "stylesheet" | "font" | "media" | "manifest" | "ping"
        ) {
            return true;
        }
    }
    let path_only = url.split('?').next().unwrap_or(url).to_ascii_lowercase();
    let static_exts = [
        ".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp", ".ico", ".css", ".woff", ".woff2",
        ".ttf", ".eot", ".otf", ".map", ".mp4", ".webm",
    ];
    if static_exts.iter().any(|ext| path_only.ends_with(ext)) {
        return true;
    }
    if let Some(mime) = entry
        .get("response")
        .and_then(|r| r.get("content"))
        .and_then(|c| c.get("mimeType"))
        .and_then(|m| m.as_str())
    {
        let m = mime.to_ascii_lowercase();
        if m.starts_with("image/")
            || m.starts_with("font/")
            || m.contains("text/css")
            || m.contains("javascript")
        {
            return true;
        }
    }
    false
}

/// Convert a HAR (HTTP Archive) JSON string into a `FlowSpec`, filtering out static assets.
pub fn import_har(input: &str, max_entries: usize) -> Result<FlowSpec, CoreError> {
    let root: Value = serde_json::from_str(input)
        .map_err(|e| CoreError::ImportError(format!("Invalid HAR JSON: {e}")))?;
    let entries = root
        .get("log")
        .and_then(|l| l.get("entries"))
        .and_then(|e| e.as_array())
        .ok_or_else(|| CoreError::ImportError("HAR missing 'log.entries' array".into()))?;

    let cap = max_entries.clamp(1, 50);
    let mut nodes = Vec::new();
    let mut edges = Vec::new();
    let mut prev_id: Option<String> = None;

    for entry in entries {
        if nodes.len() >= cap {
            break;
        }
        let req = &entry["request"];
        let url = req.get("url").and_then(|u| u.as_str()).unwrap_or("");
        if url.is_empty() || is_static_har_entry(entry, url) {
            continue;
        }

        let method = req
            .get("method")
            .and_then(|m| m.as_str())
            .unwrap_or("GET")
            .to_ascii_uppercase();

        let mut headers_map = Map::new();
        if let Some(hdrs) = req.get("headers").and_then(|h| h.as_array()) {
            for h in hdrs {
                if let Some(k) = h.get("name").and_then(|v| v.as_str()) {
                    if k.starts_with(':') {
                        continue; // skip HTTP/2 pseudo-headers
                    }
                    let v = h.get("value").and_then(|v| v.as_str()).unwrap_or("");
                    headers_map.insert(
                        k.to_string(),
                        Value::String(sanitize_header_value(k, v)),
                    );
                }
            }
        }

        let mut cfg = Map::new();
        cfg.insert("method".to_string(), Value::String(method.clone()));
        cfg.insert("url".to_string(), Value::String(url.to_string()));
        if !headers_map.is_empty() {
            cfg.insert("headers".to_string(), Value::Object(headers_map));
        }

        if let Some(text) = req
            .get("postData")
            .and_then(|p| p.get("text"))
            .and_then(|t| t.as_str())
        {
            apply_body_to_config(&mut cfg, text);
        }

        let status = entry
            .get("response")
            .and_then(|r| r.get("status"))
            .and_then(|s| s.as_u64())
            .filter(|s| (200..500).contains(s))
            .unwrap_or(200);

        let idx = nodes.len() + 1;
        let node_id = format!("har_step_{idx}");
        let label = format!("{method} {}", url.split('?').next().unwrap_or(url));

        nodes.push(NodeSpec {
            id: node_id.clone(),
            name: Some(label),
            node_type: "http_act".to_string(),
            aaa_role: Some(AaaRole::ActAssert),
            teardown: false,
            position: NodePosition {
                x: 80.0 + ((idx - 1) as f64 * 340.0),
                y: 140.0,
            },
            config: Value::Object(cfg),
            extract: HashMap::new(),
            assertions: vec![AssertionRule {
                id: None,
                kind: "status_code".to_string(),
                target: None,
                operator: Some("eq".to_string()),
                expect: Some(json!(status)),
                pattern: None,
                expr: None,
            }],
        });

        if let Some(prev) = prev_id.take() {
            edges.push(EdgeSpec {
                id: None,
                from: prev,
                source_port: "pass".to_string(),
                to: node_id.clone(),
            });
        }
        prev_id = Some(node_id);
    }

    if nodes.is_empty() {
        return Err(CoreError::ImportError(
            "No XHR/API requests found in HAR after filtering static assets".into(),
        ));
    }

    Ok(FlowSpec {
        schema_version: 1,
        id: "har-imported-flow".to_string(),
        name: "HAR Imported Flow".to_string(),
        description: Some("Imported from HTTP Archive (HAR)".to_string()),
        schedule: None,
        retry_policy: None,
        nodes,
        edges,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::validate_flow;

    #[test]
    fn import_curl_parses_post_json_headers_and_multiline() {
        let cmd = r#"
curl -X POST https://api.example.com/v1/login \
  -H "Content-Type: application/json" \
  -H 'X-Env: staging' \
  -L \
  -d '{"email":"dev@veriknot.io","ok":true}'
"#;
        let flow = import_curl(cmd).unwrap();
        let order = validate_flow(&flow).unwrap();
        assert_eq!(order, vec!["request_1"]);
        let node = &flow.nodes[0];
        assert_eq!(node.config["method"], "POST");
        assert_eq!(node.config["url"], "https://api.example.com/v1/login");
        assert_eq!(node.config["headers"]["X-Env"], "staging");
        assert_eq!(node.config["follow_redirects"], true);
        assert_eq!(node.config["body_json"]["email"], "dev@veriknot.io");
    }

    #[test]
    fn import_openapi_generates_valid_dag_from_yaml_and_json() {
        let spec_yaml = r#"
openapi: 3.0.3
info:
  title: Orders API
servers:
  - url: https://orders.example.com
paths:
  /health:
    get:
      summary: Health check
      responses:
        "200":
          description: OK
  /orders/{id}:
    post:
      summary: Create order
      requestBody:
        content:
          application/json:
            schema:
              type: object
              properties:
                sku:
                  type: string
                qty:
                  type: integer
      responses:
        "201":
          description: Created
"#;
        let flow = import_openapi(spec_yaml, 20).unwrap();
        let order = validate_flow(&flow).unwrap();
        assert_eq!(order.len(), 3);
        assert_eq!(flow.nodes[0].node_type, "arrange");
        assert_eq!(
            flow.nodes[2].config["url"],
            "{{vars.base_url}}/orders/{{vars.id}}"
        );
        assert_eq!(flow.nodes[2].config["body_json"]["qty"], 1);
        assert_eq!(flow.nodes[2].assertions[0].expect, Some(json!(201)));
    }

    #[test]
    fn import_postman_v21_converts_vars_auth_folders_and_assertions() {
        let postman_json = r#"{
  "info": {
    "name": "Auth & Users API",
    "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
  },
  "variable": [
    { "key": "base_url", "value": "https://api.example.com" },
    { "key": "api_token", "value": "raw-secret-123" }
  ],
  "item": [
    {
      "name": "Auth Folder",
      "item": [
        {
          "name": "Create User",
          "request": {
            "method": "POST",
            "header": [
              { "key": "Authorization", "value": "Bearer hardcoded-jwt-token" },
              { "key": "X-Custom", "value": "hello" }
            ],
            "url": { "raw": "{{base_url}}/v1/users" },
            "body": {
              "mode": "raw",
              "raw": "{\"email\":\"user@example.com\"}"
            }
          },
          "event": [
            {
              "listen": "test",
              "script": { "exec": ["pm.response.to.have.status(201);"] }
            }
          ]
        }
      ]
    }
  ]
}"#;
        let flow = import_postman(postman_json).unwrap();
        let order = validate_flow(&flow).unwrap();
        assert_eq!(order.len(), 2);
        assert_eq!(flow.nodes[0].node_type, "arrange");
        assert_eq!(flow.nodes[0].config["vars"]["base_url"], "https://api.example.com");
        assert_eq!(flow.nodes[0].config["vars"]["api_token"], "{{secrets.API_TOKEN}}");

        let req_node = &flow.nodes[1];
        assert_eq!(req_node.config["method"], "POST");
        assert_eq!(req_node.config["url"], "{{vars.base_url}}/v1/users");
        assert_eq!(req_node.config["headers"]["Authorization"], "Bearer {{secrets.API_TOKEN}}");
        assert_eq!(req_node.config["headers"]["X-Custom"], "hello");
        assert_eq!(req_node.config["body_json"]["email"], "user@example.com");
        assert_eq!(req_node.assertions[0].expect, Some(json!(201)));
    }

    #[test]
    fn import_har_filters_static_assets_and_redacts_secrets() {
        let har_json = r#"{
  "log": {
    "entries": [
      {
        "_resourceType": "image",
        "request": { "method": "GET", "url": "https://app.example.com/logo.png", "headers": [] },
        "response": { "status": 200, "content": { "mimeType": "image/png" } }
      },
      {
        "_resourceType": "stylesheet",
        "request": { "method": "GET", "url": "https://app.example.com/app.css", "headers": [] },
        "response": { "status": 200, "content": { "mimeType": "text/css" } }
      },
      {
        "_resourceType": "xhr",
        "request": {
          "method": "POST",
          "url": "https://api.example.com/v1/checkout",
          "headers": [
            { "name": ":method", "value": "POST" },
            { "name": "Authorization", "value": "Bearer live-secret-999" },
            { "name": "Content-Type", "value": "application/json" }
          ],
          "postData": { "text": "{\"sku\":\"PRO-1\"}" }
        },
        "response": { "status": 201, "content": { "mimeType": "application/json" } }
      }
    ]
  }
}"#;
        let flow = import_har(har_json, 30).unwrap();
        let order = validate_flow(&flow).unwrap();
        assert_eq!(order, vec!["har_step_1"]);
        let node = &flow.nodes[0];
        assert_eq!(node.config["method"], "POST");
        assert_eq!(node.config["url"], "https://api.example.com/v1/checkout");
        assert_eq!(node.config["headers"]["Authorization"], "Bearer {{secrets.API_TOKEN}}");
        assert!(node.config["headers"].get(":method").is_none());
        assert_eq!(node.config["body_json"]["sku"], "PRO-1");
        assert_eq!(node.assertions[0].expect, Some(json!(201)));
    }
}
