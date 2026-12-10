# Architecture Guide

Dokumen ini menjelaskan arsitektur aktual **VeriKnot** yang saat ini sudah terimplementasi di repository, sehingga developer baru bisa langsung memahami lokasi kode dan tanggung jawab tiap modul.

---

## 1. Struktur Workspace

```text
veriknot/
├── Cargo.toml                  # Workspace root (resolver = "2", edition 2021)
├── crates/
│   ├── veriknot-core/          # Domain model, YAML parser, DAG validator, Context/Redactor, Extract, Assertions
│   ├── veriknot-runners/       # Trait NodeRunner, HttpActRunner, CliActRunner, FlowExecutor (DAG + Retry + Port Routing)
│   ├── veriknot-storage/       # SQLite WAL persistence (`sqlx`), AES-256-GCM Secrets Vault, flow/run/alert CRUD
│   ├── veriknot-scheduler/     # Cron 5/6-field ticker, `skip_if_running` overlap guard, alert dispatch
│   ├── veriknot-notify/        # Trait Notifier (Webhook, Discord, Telegram, Slack, Email SMTP) & anti-flaky state machine
│   ├── veriknot-server/        # Axum REST API (`/api/v1/*`) + embedded React SPA (`rust-embed`)
│   └── veriknot-cli/           # Binary entry point `veriknot` (`serve`, `run`, `validate`) + seed flow
├── web/                        # React 19 + TypeScript + Vite + Tailwind v4 + @xyflow/react
├── examples/                   # Contoh file `.veriknot.yaml` siap jalan
└── docs/                       # Dokumentasi teknis developer
```

---

## 2. Alur Eksekusi Engine (`veriknot-core` + `veriknot-runners`)

```text
.veriknot.yaml
   │
   ▼ parse_flow_yaml() + validate_flow() [crates/veriknot-core/src/lib.rs]
   │  ├─ Cek schema_version == 1 & id tidak kosong
   │  ├─ Cek sintaks regex di semua assertions
   │  └─ Kahn's Algorithm [dag.rs] -> Topological Order (tolak cycle & unknown node)
   │
   ▼ FlowExecutor::execute() [crates/veriknot-runners/src/executor.rs]
      ├─ Buat ExecutionContext (env, secrets, vars, node_outputs)
      ├─ Loop tiap node sesuai Topological Order:
      │   ├─ Cek reachability via incoming edges & active_ports (pass / fail / always)
      │   │   └─ Jika tidak terjangkau -> status: Skipped
      │   ├─ execute_node_with_retry() (max_retries + exponential backoff_ms)
      │   │   ├─ "arrange": set ctx.vars dengan interpolasi {{...}}
      │   │   ├─ "http_act": HttpActRunner [http.rs] -> reqwest + batas 256 KB body
      │   │   └─ "assert": evaluasi rules terhadap target_node atau last_node_id
      │   ├─ extract_values() [extract.rs] -> simpan ke ctx.extracted[node_id]
      │   ├─ evaluate_assertion() [assertions.rs] -> hasilkan Vec<AssertionOutcome>
      │   └─ ctx.redact_output() [context.rs] -> sensor semua secret & sensitive headers
      └─ Kembalikan FlowRunResult (Passed jika semua node yang jalan lulus; Failed jika ada Failed/Error)
```

---

## 3. Keamanan & Redaksi Secret

Di `crates/veriknot-core/src/context.rs`:
1. Nilai mentah secret hanya digunakan saat interpolasi request (`{{secret.KEY}}`) dan **tidak** disimpan apa adanya ke `NodeOutput` hasil eksekusi.
2. Sebelum `NodeOutput` dikembalikan ke `FlowRunResult`:
   - Seluruh nilai non-empty di `ctx.secrets` diganti menjadi `[REDACTED]` di `body`, `body_json`, `request_url`, dan headers.
   - Header sensitif (`authorization`, `cookie`, `set-cookie`, `x-api-key`, `proxy-authorization`) selalu di-mask menjadi `[REDACTED]`.
