<p align="center">
  <img src="assets/veriknot-logo.svg" alt="VeriKnot Logo" width="420" />
</p>

<p align="center">
  <strong>Scheduled Visual AAA Testing &amp; Synthetic Monitoring Engine</strong><br />
  <em>Visual Node Graph (n8n-style) &bull; Tests-as-Code (YAML) &bull; CLI Runner &bull; Rust + React</em>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/Backend-Rust%20(Tokio%20%2B%20Axum)-orange.svg" alt="Backend: Rust" />
  <img src="https://img.shields.io/badge/Frontend-React%20%2B%20React%20Flow-61dafb.svg" alt="Frontend: React" />
  <img src="https://img.shields.io/badge/Status-Pre--Alpha%20(Spec%20Ready)-yellow.svg" alt="Status: Pre-Alpha" />
</p>

---

## What is VeriKnot?

**VeriKnot** is an open-source, self-hosted **synthetic monitoring and automated AAA (*Arrange–Act–Assert*) testing platform** built for developers who want continuous verification of their APIs, CLI commands, and applications—every minute or on any Cron schedule—without maintaining a separate heavy QA suite.

Unlike basic uptime checkers that only ping for `200 OK`, VeriKnot lets you connect multi-step test flows visually like **n8n**, version them cleanly as **YAML (`Tests-as-Code`)**, or execute them directly from your terminal/CI via **CLI**.

---

## Key Features

- **3-in-1 Authoring & Execution:**
  - **Visual Node Graph:** Drag-and-connect interactive canvas (`@xyflow/react`) with `pass` / `fail` / `always` ports and live SSE execution streaming.
  - **Tests-as-Code (`.veriknot.yaml`):** Lossless bidirectional sync between the visual graph and Git-friendly YAML files.
  - **CLI Runner (`veriknot`):** Run flows manually or in CI/CD pipelines (`veriknot run`), or launch the full self-hosted server (`veriknot serve`).
- **Hybrid AAA (*Arrange–Act–Assert*) Pattern:**
  - Quick inline assertions directly inside **Act** nodes, plus dedicated **Arrange**, **Assert**, and **Branch/Control** nodes for dynamic multi-step workflows (e.g., *Login → Extract JWT → Call API → Assert JSON & Latency*).
- **Rich Assertion Engine:**
  - `status_code`, `exact`, `contains`, `regex` (linear-time, ReDoS-safe + capture extraction), `jsonpath`, `header`, `latency_ms`, `json_schema`, and sandboxed `rhai` custom scripts.
- **Anti-Flaky Scheduling & Evidence Diff:**
  - Built-in Cron scheduler (`skip_if_running` overlap policy), configurable `retry_count` + backoff, `consecutive_failures` threshold, secret redaction (`[REDACTED]`), and **Expected vs Actual** diff capture.
- **Single-Binary Self-Hosted:**
  - Powered by **Rust** (`tokio`, `axum`, `reqwest`, `sqlx` + SQLite WAL) with an embedded React SPA—zero external database or runtime required.

---

## Quick Start

### Option 1: Docker (Recommended)
```bash
docker run -d \
  --name veriknot \
  -p 8080:8080 \
  -v veriknot-data:/data \
  -e VERIKNOT_ADMIN_TOKEN="change-me-to-a-long-random-string" \
  ghcr.io/alulcode45/veriknot:latest
```
Open **VeriKnot Studio** at `http://localhost:8080` and sign in with the admin token. Without a token the API is unauthenticated; see [Security & Hardening](docs/security.md).

### Option 2: CLI / Local Binary
```bash
# Bootstrap a starter flow, validate, and run once
veriknot init flow.veriknot.yaml --template http
veriknot validate flow.veriknot.yaml
veriknot run flow.veriknot.yaml

# Or start the full Web Studio + Cron scheduler
veriknot serve --host 127.0.0.1 --port 8080
```

---

## Quick Example (`.veriknot.yaml`)

```yaml
schema_version: 1
id: auth-checkout-monitor
name: "Auth & Profile Health Flow"
schedule:
  cron: "*/1 * * * *"
  overlap_policy: skip_if_running
retry_policy:
  max_retries: 2
  backoff_ms: 1000

nodes:
  - id: login
    type: http_act
    aaa_role: arrange_act
    position: { x: 100, y: 120 }
    config:
      method: POST
      url: "{{env.BASE_URL}}/api/login"
      body_json:
        email: "{{env.TEST_EMAIL}}"
        password: "{{secret.TEST_PASSWORD}}"
    extract:
      token:
        type: jsonpath
        expr: "$.data.access_token"
    assertions:
      - type: status_code
        expect: 200

  - id: check_profile
    type: http_act
    aaa_role: act_assert
    position: { x: 420, y: 120 }
    config:
      method: GET
      url: "{{env.BASE_URL}}/api/me"
      headers:
        Authorization: "Bearer {{nodes.login.extract.token}}"
    assertions:
      - type: status_code
        expect: 200
      - type: latency_ms
        operator: lt
        expect: 500
      - type: regex
        target: body
        pattern: '"role"\s*:\s*"(admin|member)"'

edges:
  - from: login
    source_port: pass
    to: check_profile
```

---

## Architecture & Tech Stack

| Layer | Technology | Purpose |
|---|---|---|
| **Core Engine & CLI** | Rust (`tokio`, `clap`, `regex`, `rhai`) | DAG validation, interpolation, assertion evaluators, CLI runner |
| **HTTP & Process Runners** | `reqwest`, `tokio::process` | REST/HTTP probing & CLI command testing |
| **Storage & Vault** | `sqlx` (SQLite WAL / PostgreSQL), AES-256-GCM | Flow versions, redacted evidence, encrypted secrets |
| **Web Server & UI** | `axum`, `rust-embed`, React, TypeScript, `@xyflow/react`, Tailwind | Single-binary REST/SSE server & interactive visual flow studio |

---

## Roadmap

- **Phase 1 — MVP (`v0.1.0`):** Native Rust DAG engine, HTTP/REST runner, Hybrid AAA assertions, SQLite WAL, Cron scheduler, Visual Node Editor + Live Run Viewer, Webhook/Discord/Telegram alerts, `veriknot serve` & `veriknot run`.
- **Phase 2 (`v0.2.0` — Implemented):** Bidirectional YAML ↔ Graph editor, CLI Command Runner node, Rhai & JSON Schema assertions, Encrypted Secrets Vault, Slack & Email alerts, Live SSE run streaming, Uptime/p50/p95 Metrics, multi-stage `Dockerfile`, and GitHub Actions CI.
- **Phase 3 (`v0.3.0` — Implemented):** External test tool adapters (**Pytest, Jest, Vitest, Pest, Go test, JUnit XML**), **GraphQL & WebSocket runners** (`graphql_act`, `ws_act`), **Flow Templates Gallery** (`GET /api/v1/templates`, `veriknot init --list`), **Public Status Page** (`/status`), and **cURL / OpenAPI Importer** (`POST /api/v1/import`, `veriknot import`).
- **Phase 4 (`v1.0.0` / `v1.x` — In Progress):** **Headless Browser GUI testing** (`browser_act` via native CDP + PNG screenshots — implemented), gRPC & DB runners, Multi-tenant/RBAC, Load & Stress Testing mode, Distributed Workers, and Official SDKs.

---

## Documentation

- [Documentation Index](docs/README.md) — Daftar lengkap panduan developer
- [Architecture Guide](docs/architecture.md) — Struktur Cargo workspace, `web/`, & alur DAG engine
- [DSL Reference (`.veriknot.yaml`)](docs/dsl-reference.md) — Spesifikasi node, assertions, extract, & interpolasi
- [CLI Reference](docs/cli-reference.md) — Panduan `veriknot validate`, `veriknot run`, & `veriknot serve`
- [Extending Runners](docs/extending-runners.md) — Cara menambah `NodeRunner` & evaluator assertion baru
- [Changelog](CHANGELOG.md) — Riwayat perubahan fitur

---

## Contributing & Support

VeriKnot is open-source under the **[MIT License](LICENSE)**. Contributions, bug reports, and feature ideas are warmly welcomed! See [CONTRIBUTING.md](CONTRIBUTING.md) for local setup and guidelines.

If VeriKnot helps you monitor your systems and saves you time, consider supporting its ongoing development:
- **GitHub Sponsors / Donations:** *(Coming soon — links will be added upon first release)*
