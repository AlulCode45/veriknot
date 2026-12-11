# Changelog

Semua perubahan penting pada proyek **VeriKnot** dicatat di file ini.

## [Unreleased]

### Added — Paket B (Observability & Engine Depth)
- **OpenTelemetry Trace Correlation (`traceparent`):**
  - `veriknot-core` & `veriknot-runners`: setiap run menghasilkan 32-hex `trace_id` (`FlowRunResult.trace_id`), menyuntikkan header W3C `traceparent`, `x-veriknot-synthetic: true`, dan `x-veriknot-flow-id` pada `http_act` & `graphql_act`.
  - `veriknot-storage`, `veriknot-server` & `web/`: endpoint `/api/v1/observability/config`, pengaturan template URL tracer di Settings, serta badge `trace_id` + tombol Copy & tautan **View trace** di tab Runs.
- **Browser Root-Cause Diagnostics (`browser_act`):**
  - `veriknot-runners`: CDP runner mengaktifkan `Runtime.enable` & `Network.enable` untuk menangkap `console_errors` (`Runtime.consoleAPICalled` / `exceptionThrown`) dan `failed_requests` (`Network.responseReceived` >= 400 / `loadingFailed`) ke `NodeOutput` (termasuk redaksi secret).
  - `web/`: tab **Diagnostics** di `ResponseViewer` untuk melihat console error dan request gagal langsung dari hasil run.
- **Control Flow & Reusable Nodes (`delay` & `subflow`):**
  - `veriknot-runners` & `veriknot-scheduler`: dukungan node `delay` (`duration_ms` 0–300.000 ms) dan `subflow` (`StorageFlowResolver`, guard siklus & batas kedalaman 5, propagasi `vars` dan `extract` ke parent flow).
  - `web/`: node `delay` dan `subflow` tersedia di `NodePicker`, `VeriKnotNode`, dan `NodeInspector`.

### Added — Paket A (Production & DX)
- **Run Single Node Debugging:**
  - `veriknot-runners` & `veriknot-scheduler`: `FlowExecutor::execute_single_node` & `Scheduler::run_single_node` menjalankan satu node terisolasi menggunakan vars/extracts dari run terakhir dan opsional YAML belum tersimpan.
  - `veriknot-server` & `web/`: endpoint `POST /api/v1/flows/{id}/nodes/{node_id}/run` serta tombol Play pada floating hover toolbar node di Canvas.
- **Flow Version History & 1-Click Rollback:**
  - `veriknot-storage`: tabel `flow_versions` otomatis mencatat versi baru saat YAML berubah + `restore_flow_version`.
  - `veriknot-server` & `web/`: endpoint `/api/v1/flows/{id}/versions` & `/restore`, serta `VersionHistoryModal` dengan diff YAML baris-per-baris dan tombol Restore.
- **Incident Management & Status Page Branding (`/status`):**
  - `veriknot-storage` & `veriknot-scheduler`: tabel `incidents`, `incident_updates`, `app_settings`; insiden otomatis dibuat saat alert `FAILURE` dan otomatis `resolved` saat `RECOVERY`.
  - `veriknot-server` & `web/`: endpoint `/api/v1/incidents*` & `/api/v1/status/config`, tab Settings **Incidents & Status**, serta branding & timeline insiden pada `/status`.
- **Security, Audit Log & Production Stack:**
  - `veriknot-server` & `veriknot-cli`: flag `--cookie-secure`, rate limit login per-IP, limit body per rute (`/import`, `/run`), dan `audit_logs` (`GET /api/v1/audit` + tab Settings **Audit Log**).
  - `docker-compose.yml` & `deploy/`: stack produksi siap pakai dengan Caddy TLS proxy, Prometheus scrape config, dan dashboard Grafana bawaan (`deploy/grafana/dashboards/veriknot-overview.json`).

## [0.4.0] - 2026-12-11

### Added
- **Web Studio Code-Splitting (Langkah 16):**
  - `web/`: pemisahan vendor chunk (`vendor-react`, `vendor-xyflow`, `vendor-icons`, `vendor-yaml`) dan `React.lazy` pada rute `/` vs `/status`.
- **Prometheus `/metrics` & GitOps Folder Sync (Langkah 15):**
  - `veriknot-server`: endpoint `GET /metrics` (Prometheus Text Exposition Format) untuk status `veriknot_flow_up`, `veriknot_flow_uptime_ratio_24h`, `veriknot_flow_runs_24h`, `veriknot_flow_latency_p50_ms_24h`, `veriknot_flow_latency_p95_ms_24h`, dan `veriknot_flow_in_maintenance` (ikut dilindungi `--admin-token`).
  - `veriknot-scheduler` & `veriknot-cli`: `--watch-dir` (`VERIKNOT_WATCH_DIR`) untuk hot-reload file `*.veriknot.yaml`, `--watch-dir-prune`, dan `--retention-days` (`VERIKNOT_RETENTION_DAYS`, default `30`).
- **Infrastructure Monitors & Maintenance Windows (Langkah 14):**
  - `veriknot-runners`: `TcpActRunner` (`type: tcp_act`, koneksi & banner opsional), `DnsActRunner` (`type: dns_act`, resolusi `A`/`AAAA`/`ANY` & verifikasi IP), dan `TlsActRunner` (`type: tls_act`, TLS handshake + cek sisa masa berlaku sertifikat X.509 `min_days_remaining`), terintegrasi dengan `--block-private-networks`.
  - `veriknot-storage`, `veriknot-scheduler`, `veriknot-server`: tabel `maintenance_windows`, endpoint `/api/v1/maintenance`, penekanan pengiriman alert (`delivery_status = "SUPPRESSED"`) saat maintenance aktif, dan flag `in_maintenance` pada `/api/v1/status`.
  - `web/`: node **TCP Port**, **DNS Lookup**, dan **TLS Certificate** di Canvas/Inspector, panel **Maintenance windows (Silence alerts)** di Settings -> Alerts, serta badge `Maintenance` di `/status`.
- **Security Hardening (Langkah 13):**
  - Admin token authentication (`--admin-token` / `VERIKNOT_ADMIN_TOKEN`): bearer header or `HttpOnly` `SameSite=Strict` session cookie via `POST /api/v1/auth/login`, constant-time comparison, login rate limit (5 failures/min), and `GET /api/v1/auth/status`. Health, public status, and the Studio assets stay public.
  - SSRF guard (`--block-private-networks`, `--allow-host`): blocks loopback, private, link-local (cloud metadata), and CGNAT targets for `http_act`, `graphql_act`, `ws_act`, and `browser_act` navigation; redirects are disabled while active.
  - CORS is now same-origin by default; `--cors-origin` opts in specific origins (previously fully permissive).
  - `web/`: `AuthGate` sign-in screen (keeps the app mounted on session expiry so unsaved edits survive) and a Sign out menu item.
  - New `docs/security.md`.
- **Headless Browser E2E Runner (Langkah 12 / Phase 4):**
  - `veriknot-runners`: `BrowserActRunner` (`type: browser_act`) via Chrome DevTools Protocol (CDP) mendukung `goto`, `wait_for`, `click`, `fill`, `assert_text`, `eval`, remote `cdp_url` atau auto-launch Chromium lokal (dibatasi `--disable-cli-runner`), serta capture screenshot PNG (`on_failure` / `always` / `never`).
  - `veriknot-core`: Menambahkan template `browser` (`examples/browser-e2e.veriknot.yaml`).
  - `web/`: Dukungan node **Browser E2E** di `NodePicker`, `VeriKnotNode`, `NodeInspector` (step builder), serta tab `Screenshot` + tombol download PNG di `ResponseViewer`.
- **Public Status Page & cURL / OpenAPI Importer (Langkah 11):**
  - `veriknot-core`: `import_curl` (multi-line, header, `-d`/`--data-raw`, `-X`, `-L`) dan `import_openapi` (OpenAPI 3.x YAML/JSON -> chained `arrange` + `http_act` DAG).
  - `veriknot-storage` & `veriknot-server`: `get_public_status`, endpoint `GET /api/v1/status?hours=24`, dan `POST /api/v1/import`.
  - `veriknot-cli`: Subcommand `veriknot import <FILE> --format curl|openapi [-o OUTPUT]`.
  - `web/`: Halaman publik `/status` (`PublicStatusPage`) dengan 30-run heartbeat bar, pemilih `24h | 7d | 30d`, auto-refresh 30s, serta `ImportModal` di Web Studio.

## [0.3.0] - 2026-12-11

### Added
- **External Test Tool Adapters (Langkah 8 / Phase 3):**
  - `veriknot-runners`: `AdapterActRunner` (`type: adapter_act`) mendukung **Pytest**, **Jest**, **Vitest**, **Pest**, **Go test**, dan **JUnit XML** generik dengan parser `quick-xml` / JSON / NDJSON yang mengonversi setiap test case ke `AssertionOutcome`, serta proteksi `--disable-cli-runner` dan redaksi secret.
  - `web/`: Dukungan node **Test Adapter** di `NodePicker`, `VeriKnotNode`, dan `NodeInspector` (pilihan framework, command override, args, `cwd`, `report_path`, `timeout_ms`).
  - Contoh baru `examples/adapter-tests.veriknot.yaml`.
- **GraphQL & WebSocket Runners (Langkah 9 / Phase 3):**
  - `veriknot-runners`: `GraphqlActRunner` (`type: graphql_act`, query/operationName/variables, deteksi `errors` array otomatis dengan `fail_on_graphql_errors`) dan `WsActRunner` (`type: ws_act`, handshake headers, `send_messages`, `expect_messages`, `tokio-tungstenite` + `rustls-tls-webpki-roots`).
  - `web/`: Dukungan node **GraphQL Request** dan **WebSocket** di `NodePicker`, `VeriKnotNode`, dan `NodeInspector`.
  - Contoh baru `examples/graphql-ws.veriknot.yaml`.
- **Flow Templates Gallery & Release (`v0.3.0` / Langkah 10):**
  - `veriknot-core`: Registry `builtin_templates()` & `find_template()` di `templates.rs` dengan 5 template terkurasi (`http`, `auth-chain`, `cli`, `adapter`, `graphql-ws`), termasuk contoh baru `examples/auth-chain.veriknot.yaml`.
  - `veriknot-server` & `veriknot-cli`: Endpoint `GET /api/v1/templates` serta dukungan `veriknot init --list` untuk seluruh template.
  - `web/`: `TemplateGalleryModal` dengan pencarian & filter kategori, akses dari `FlowSidebar` dan empty state Canvas.

## [0.2.0] - 2026-12-11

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
- **Storage, Scheduler & Alert Notifiers (Langkah 3):**
  - `veriknot-storage`: SQLite WAL (`sqlx`) dengan `busy_timeout`, migrasi idempotent (`flows`, `flow_runs`, `alert_channels`, `alert_rules`, `alert_events`), dan `prune_old_runs`.
  - `veriknot-notify`: `WebhookNotifier`, `DiscordNotifier`, `TelegramNotifier`, serta state machine anti-flaky (`evaluate_alert_transition` untuk `Failure` & `Recovery`).
  - `veriknot-scheduler`: Normalisasi Cron 5/6-field, `skip_if_running` overlap guard, concurrency `Semaphore`, dan integrasi persistence + alert dispatch.
  - Dokumentasi baru: `docs/storage-scheduler-alerts.md`.
- **Web Server, Embedded React Flow Studio & `veriknot serve` (Langkah 4):**
  - `veriknot-server`: REST API lengkap (`/api/v1/flows`, `/run`, `/runs`, `/alerts/channels`, `/alerts/rules`) + embedded React SPA via `rust-embed`.
  - `web/`: VeriKnot Studio interaktif dengan `@xyflow/react`, sinkronisasi dua arah **Visual ↔ YAML**, Node Inspector, dan **Expected vs Actual Diff Viewer**.
  - `veriknot-cli`: `veriknot serve` terhubung ke `Storage` SQLite WAL, background `Scheduler`, dan auto-seed flow contoh saat database kosong.
  - Dokumentasi baru: `docs/api-reference.md`.
- **Web Studio UI Redesign (Industrial Workflow Editor):**
  - Design tokens (`web/src/styles/tokens.css`) dengan tema **Light default** (`#F6F7F9`/`#FFFFFF`/`#2F6FED`) + **Dark theme** (`#14161A`/`#1B1E24`/`#5B8DEF`), sentence case, serta font lokal `@fontsource-variable/geist` dan `@fontsource-variable/geist-mono`.
  - App Shell baru (`Header` 52px dengan inline rename, tab `Editor | Runs | Settings`, toggle `Active/Paused`, `Saved/Unsaved`, `...` menu; `FlowSidebar` 240px collapsible ke rail 56px tanpa Recent Runs).
  - Canvas & Node bergaya workflow editor: `VeriKnotNode` 264px (icon tile 36px, port lingkaran 10px dengan konstanta offset `28/48/68px` sejajar label luar + tombol `+`, hover toolbar), `VeriKnotEdge` solid bezier dengan hover `+`/`×`, auto-layout topologis (`Tidy up`), `NodePicker`, kontrol zoom/minimap 160x100, serta floating `Run flow`.
  - `FlowSummaryPanel`, `NodeInspector` (tab `Arrange | Request | Assert | Settings`, `CustomSelect`, `TemplateInput` dengan highlight `{{ }}` & preview interpolasi, `AssertionCard` terstruktur), `NodeDetailModal` (3 kolom Input/Settings/Output), `RunsView` (filter, waterfall, `Show on canvas`, `DiffViewer` Unified/Split, `ResponseViewer`, `AlertTimeline`), `SettingsView`, `YamlModal`, Undo/Redo, dan pintasan keyboard.
- **CLI Command Runner & Sandboxed Assertions (Langkah 5):**
  - `veriknot-core`: Dukungan output CLI (`exit_code`, `stdout`, `stderr`) di `NodeOutput`, interpolasi, redaksi secret, dan 3 evaluator assertion baru (`exit_code`, `json_schema`, serta `rhai` sandboxed dengan `max_operations`).
  - `veriknot-runners` & `veriknot-cli`: `CliActRunner` (`type: cli_act`, timeout `kill_on_drop`, batas 256 KB), flag `--disable-cli-runner` pada `veriknot serve`, serta contoh `examples/cli-health.veriknot.yaml`.
  - `web/`: Dukungan penuh `cli_act` ("CLI Command"), `exit_code`, `json_schema`, `rhai`, dan tab `Stdout`/`Stderr` di `ResponseViewer`.
- **Environments Vault, Slack/SMTP & Settings UI (Langkah 6):**
  - `veriknot-storage`: `SecretVault` AES-256-GCM (`VERIKNOT_MASTER_KEY` / `~/.veriknot/master.key`) dan tabel `environments` (secret merge tanpa ekspos nilai plaintext).
  - `veriknot-notify`: `SlackNotifier` dan `EmailNotifier` (async SMTP via `lettre`).
  - `veriknot-scheduler` & `veriknot-server`: Resolusi environment default saat run dan endpoint `/api/v1/environments` + `/api/v1/alerts/rules` CRUD.
  - `web/`: Tab Settings lengkap dengan `EnvironmentsSection` dan `AlertsSection`.
- **Live SSE Streaming, Metrics, Docker & CI (Langkah 7):**
  - `veriknot-core`, `veriknot-runners`, `veriknot-scheduler`, `veriknot-server`: `RunEvent` (`run_started`, `node_started`, `node_finished`, `run_finished`) dan endpoint SSE `GET /api/v1/flows/{id}/run/stream`.
  - `veriknot-storage` & `veriknot-server`: `FlowMetrics` (`uptime_pct`, `total_runs`, `p50_ms`, `p95_ms`, `avg_ms`) dan endpoint `GET /api/v1/flows/{id}/metrics?hours=24`.
  - `web/`: Live per-node/edge progress streaming di Canvas (`EventSource` + fallback `POST /run`) dan metrics strip (`24h | 7d | 30d`) di `RunsView`.
  - `Dockerfile`, `.dockerignore`, dan `.github/workflows/ci.yml` (frontend build + `cargo clippy` + `cargo test`).
- **Release Packaging (`v0.2.0`):**
  - `veriknot init [OUTPUT] [--template http|cli] [--force]` di `veriknot-cli` untuk bootstrap file `.veriknot.yaml` dari template bawaan.
  - `.github/workflows/release.yml` untuk auto-build binary multi-platform (`x86_64-unknown-linux-gnu`, `aarch64-apple-darwin`, `x86_64-apple-darwin`), push Docker image ke GHCR, dan publikasi GitHub Release pada tag `v*`.
