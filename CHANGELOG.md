# Changelog

Semua perubahan penting pada proyek **VeriKnot** dicatat di file ini.

## [Unreleased]

### Added
- **Repository & Brand:** Inisialisasi repo MIT License, `.gitignore`, logo SVG (`assets/veriknot-logo.svg`), dan `README.md`.
- **Cargo Workspace & Frontend Studio (Langkah 1):**
  - 7 crate Rust: `veriknot-core`, `veriknot-runners`, `veriknot-storage`, `veriknot-scheduler`, `veriknot-notify`, `veriknot-server`, `veriknot-cli`.
  - Frontend `web/` berbasis React 19 + TypeScript + Vite + Tailwind v4 + `@xyflow/react`.
  - Endpoint health check `GET /api/v1/health` pada `veriknot-server`.
- **Core DAG Engine, Assertions & HTTP Runner (Langkah 2):**
  - Parser `.veriknot.yaml` (`schema_version: 1`) dan validasi DAG menggunakan Kahn's algorithm (`validate_flow`, deteksi cycle & duplicate node).
  - `ExecutionContext` dengan interpolasi `{{env.*}}`, `{{secret.*}}`, `{{vars.*}}`, `{{nodes.*}}` serta `Redactor` (`[REDACTED]`) untuk secret dan header sensitif.
  - Ekstraksi variabel (`jsonpath`, `regex`, `header`, `status_code`).
  - 7 evaluator assertion MVP: `status_code`, `exact`, `contains`, `regex`, `jsonpath`, `latency_ms`, `header`.
  - `HttpActRunner` (`reqwest`, timeout, redirect policy, batas body 256 KB dengan `truncated: true`) dan `FlowExecutor` (routing port `pass`/`fail`/`always`, status `Skipped`, dan `retry_policy` + backoff).
  - Subcommand CLI `veriknot validate` dan `veriknot run` (`--json`, `--env KEY=VALUE`) beserta contoh `examples/http-health.veriknot.yaml`.
- **Developer Documentation:** Panduan `docs/` (`architecture.md`, `dsl-reference.md`, `cli-reference.md`, `extending-runners.md`), `CONTRIBUTING.md`, dan `CHANGELOG.md`.
