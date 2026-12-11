# VeriKnot DSL Reference (`.veriknot.yaml`)

File `.veriknot.yaml` adalah format deklaratif kanonik (`schema_version: 1`) yang dipakai oleh `veriknot validate`, `veriknot run`, dan nantinya disinkronkan dua arah dengan Visual Node Editor.

---

## 1. Struktur Top-Level (`FlowSpec`)

| Field | Tipe | Wajib | Keterangan |
|---|---|---|---|
| `schema_version` | `u32` | Ya | Saat ini harus `1`. |
| `id` | `string` | Ya | Identifier unik flow (tidak boleh kosong). |
| `name` | `string` | Ya | Nama deskriptif flow. |
| `description` | `string` | Tidak | Penjelasan singkat flow. |
| `schedule` | `ScheduleSpec` | Tidak | `cron`, `timezone` (default `"UTC"`), `overlap_policy` (default `"skip_if_running"`). |
| `retry_policy` | `RetryPolicy` | Tidak | `max_retries` (default `0`), `backoff_ms` (default `1000`), `backoff_multiplier` (default `2.0`). |
| `nodes` | `Vec<NodeSpec>` | Tidak | Daftar node dalam graf. |
| `edges` | `Vec<EdgeSpec>` | Tidak | Daftar koneksi antar node. |

---

## 2. Node Types (`NodeSpec`)

Setiap node memiliki field `id`, `type`, `name` (opsional), `aaa_role` (`arrange | act | assert | arrange_act | act_assert`), `position: { x, y }`, `config`, `extract`, dan `assertions`.

### 2.1 `arrange`
Menyiapkan variabel lokal (`ctx.vars`) sebelum node `Act` berjalan.
```yaml
- id: arrange_cfg
  type: arrange
  aaa_role: arrange
  config:
    vars:
      email: "dev@veriknot.io"
      target_url: "{{env.BASE_URL}}/health"
```

### 2.2 `http_act`
Menjalankan HTTP/REST request menggunakan `HttpActRunner`.
```yaml
- id: login
  type: http_act
  aaa_role: arrange_act
  config:
    method: POST                # Default: GET
    url: "{{env.BASE_URL}}/api/login"
    headers:
      Content-Type: "application/json"
    body_json:                  # Atau gunakan body_raw: "..."
      email: "{{vars.email}}"
      password: "{{secret.PASS}}"
    timeout_ms: 15000           # Default: 15000
    follow_redirects: true      # Default: true
```
*Catatan:* Response body lebih dari **256 KB** otomatis di-truncate (`truncated: true`).

### 2.3 `cli_act`
Menjalankan perintah CLI atau shell script lokal dengan `CliActRunner` (capture `exit_code`, `stdout`, `stderr`, dan auto-parse `body_json` jika `stdout` berupa JSON valid).
```yaml
- id: check_cli
  type: cli_act
  aaa_role: act_assert
  config:
    command: "echo"
    args: ['{"status":"ok"}']
    shell: false                # True untuk sh -c / cmd /C
    cwd: "/app"                 # Opsional
    timeout_ms: 30000           # Default: 30000
```

### 2.4 `adapter_act`
Menjalankan external test suite (**Pytest**, **Jest**, **Vitest**, **Pest**, **Go test**, atau **JUnit XML**) dengan `AdapterActRunner` dan mengonversi setiap test case menjadi `AssertionOutcome`.
```yaml
- id: api_tests
  type: adapter_act
  aaa_role: act_assert
  config:
    framework: pytest           # pytest | jest | vitest | pest | go_test | junit
    command: ""                 # Opsional; kosongkan untuk memakai perintah default framework
    args: ["tests/api"]         # Mendukung {{report_path}} jika command custom menulis file JUnit XML
    cwd: "/app"                 # Opsional
    report_path: ""             # Opsional (otomatis temp file untuk pytest/pest/junit)
    timeout_ms: 60000           # Default: 60000
```

### 2.5 `graphql_act`
Mengirim request GraphQL (`POST`) dengan `GraphqlActRunner`.
```yaml
- id: gql_check
  type: graphql_act
  aaa_role: act_assert
  config:
    url: "{{env.BASE_URL}}/graphql"
    operation_name: "Health"    # Opsional
    query: "query Health { __typename }"
    variables:                  # Opsional
      limit: 10
    headers:
      Authorization: "Bearer {{secret.API_TOKEN}}"
    fail_on_graphql_errors: true # Default: true (gagal bila body_json.errors non-empty)
    timeout_ms: 15000            # Default: 15000
```

### 2.6 `ws_act`
Membuka koneksi WebSocket (`ws://` / `wss://`), mengirim daftar pesan teks, menunggu sejumlah frame balasan, dan mengevaluasi assertions terhadap payload terakhir.
```yaml
- id: ws_echo
  type: ws_act
  aaa_role: act_assert
  config:
    url: "wss://echo.example.com/ws"
    headers:
      Authorization: "Bearer {{secret.WS_TOKEN}}"
    send_messages: ['{"type":"ping"}']
    expect_messages: 1          # Default: 1
    timeout_ms: 10000           # Default: 10000
```

### 2.7 `browser_act`
Menjalankan Headless Browser E2E test via Chrome DevTools Protocol (CDP) dengan `BrowserActRunner` (menggunakan Chromium lokal atau remote `cdp_url`), mendukung langkah DOM interaktif dan capture screenshot PNG.
```yaml
- id: e2e_login
  type: browser_act
  aaa_role: act_assert
  config:
    url: "https://example.com"
    cdp_url: ""                  # Opsional: ws://... atau http://127.0.0.1:9222
    viewport: { width: 1280, height: 800 }
    screenshot: on_failure       # on_failure | always | never
    timeout_ms: 30000
    steps:
      - action: wait_for
        selector: "h1"
      - action: assert_text
        selector: "h1"
        contains: "Example Domain"
```
Aksi `steps` yang didukung: `goto`, `wait_for`, `click`, `fill`, `assert_text` (`contains` / `exact`), dan `eval`.

### 2.8 `tcp_act`, `dns_act`, dan `tls_act`
Monitor infrastruktur jaringan di `crates/veriknot-runners/src/net.rs` (mengikuti kebijakan `--block-private-networks` untuk `tcp_act` & `tls_act`):
```yaml
- id: db_port
  type: tcp_act
  config:
    host: "db.example.com"
    port: 5432
    send: ""                 # Opsional
    expect_banner: false     # Default: false
    timeout_ms: 5000

- id: api_dns
  type: dns_act
  config:
    host: "api.example.com"
    record_type: ANY         # ANY | A | AAAA
    expect_ip: ""            # Opsional
    timeout_ms: 5000

- id: api_tls
  type: tls_act
  config:
    host: "api.example.com"
    port: 443
    min_days_remaining: 14   # Gagal bila sisa masa berlaku sertifikat < 14 hari
    timeout_ms: 10000
```

### 2.9 `assert`
Mengevaluasi `assertions` terhadap output node upstream (`config.target_node`, atau node terakhir yang berjalan jika tidak diisi).

### `delay`
Menjeda eksekusi selama `duration_ms` milidetik (maksimal `300000` ms).
```yaml
- id: wait_async
  type: delay
  config:
    duration_ms: 1500
```

### `subflow`
Memanggil flow lain yang tersimpan (`config.flow_id`) dengan proteksi siklus dan batas kedalaman rekursi 5, serta mengekspos hasil ekstraksi child flow ke `{{nodes.<id>.extract.<key>}}`.
```yaml
- id: auth
  type: subflow
  config:
    flow_id: "auth-chain"
    vars:
      env_hint: "staging"
```

---

## 3. Interpolasi Template (`{{...}}`)

- `{{env.KEY}}` — Dari environment map / `--env KEY=VALUE`.
- `{{secret.KEY}}` — Dari secrets map (otomatis di-redact di output).
- `{{vars.KEY}}` — Dari variabel yang diset node `arrange`.
- `{{nodes.<id>.extract.<var>}}` — Dari hasil `extract` node sebelumnya.
- `{{nodes.<id>.status_code}}`, `{{nodes.<id>.exit_code}}`, `{{nodes.<id>.body}}`, `{{nodes.<id>.stdout}}`, `{{nodes.<id>.stderr}}`, `{{nodes.<id>.latency_ms}}` — Output langsung node sebelumnya.

---

## 4. Variable Extraction (`extract`)

| `type` | `expr` | Contoh |
|---|---|---|
| `jsonpath` | Path dot/bracket | `"$.data.access_token"` |
| `regex` | Pola regex (ambil group 1 jika ada, atau match penuh) | `'"token":"([^"]+)"'` |
| `header` | Nama response header (case-insensitive) | `"x-request-id"` |
| `status_code` | Tidak butuh expr khusus | `""` |
| `exit_code` | Tidak butuh expr khusus | `""` |
| `stdout` / `stderr` | Tidak butuh expr khusus | `""` |

---

## 5. Assertion Evaluators (`assertions`)

| `type` | `target` Default | Opsi & Contoh |
|---|---|---|
| `status_code` | `status` | `expect: 200`, `[200, 201]`, atau `"2xx"` |
| `exact` | `body` | `target: body \| status \| latency \| header.<name>`, `expect: "ok"` |
| `contains` | `body` | `expect: "admin"` |
| `regex` | `body` | `pattern: '"role"\s*:\s*"admin"'` (aman dari ReDoS) |
| `jsonpath` | `body` | `expr: "$.data.id"`, `operator: exists \| eq \| neq \| gt \| lt \| contains \| matches`, `expect: 42` |
| `latency_ms` | `latency` | `operator: lt \| lte \| gt \| gte \| eq`, `expect: 500` |
| `header` | `headers` | `target: "header.content-type"`, `operator: exists \| eq \| contains \| matches`, `expect: "application/json"` |
| `exit_code` | `exit_code` | `expect: 0` atau `[0, 2]` |
| `json_schema` | `body` | `expect: { type: "object", required: ["ok"] }` |
| `rhai` | `output` | `expr: "exit_code == 0 && json.ok == true"` (sandboxed `max_operations: 10000`) |

---

## 6. Edge Ports (`edges`)

- `source_port: pass` *(default)* — Aktif jika node asal berstatus `Passed`.
- `source_port: fail` — Aktif jika node asal berstatus `Failed` atau `Error`.
- `source_port: always` — Aktif baik saat `Passed`, `Failed`, maupun `Error`.

Node yang tidak memiliki jalur aktif dari edge masuk akan ditandai `Skipped`.
