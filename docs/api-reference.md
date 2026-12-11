# REST API Reference (`/api/v1`)

Server HTTP Axum dijalankan oleh `veriknot serve` (default `http://127.0.0.1:8080`) dan sekaligus menyajikan embedded React SPA (`web/dist`) pada rute non-API.

> **Autentikasi:** bila server dijalankan dengan `--admin-token` / `VERIKNOT_ADMIN_TOKEN`, semua endpoint kecuali `health`, `status`, dan `auth/*` memerlukan `Authorization: Bearer <token>` atau cookie sesi dari `/api/v1/auth/login` (respons `401` bila tidak ada). Lihat [Security & Hardening](security.md).

---

## Endpoints

| Method | Path | Deskripsi |
|---|---|---|
| `GET` | `/api/v1/health` | Status server & versi (`{"status":"ok","service":"veriknot","version":"0.4.0"}`). |
| `GET` | `/api/v1/status?hours=24` | Ringkasan Public Status Page (`overall_status`, per-flow `uptime_pct`, `p95_ms`, dan 30 tick riwayat eksekusi terakhir). |
| `GET` | `/api/v1/auth/status` | Publik. `{ "auth_required": bool, "authenticated": bool }`. |
| `POST` | `/api/v1/auth/login` | Publik. Body `{ "token": "..." }`; sukses mengeluarkan cookie sesi `HttpOnly`. `401` bila salah, `429` setelah 5 kegagalan/menit. |
| `POST` | `/api/v1/auth/logout` | Publik. Menghapus cookie sesi. |
| `GET` | `/api/v1/templates` | Daftar 6 template starter bawaan (`FlowTemplate[]`: `http`, `auth-chain`, `cli`, `adapter`, `graphql-ws`, `browser`). |
| `POST` | `/api/v1/import` | Konversi perintah `curl` atau spesifikasi `openapi` 3.x (YAML/JSON) menjadi `.veriknot.yaml` & `FlowSpec`. |
| `GET` | `/api/v1/flows` | Daftar seluruh flow tersimpan (`Vec<StoredFlow>`). |
| `POST` | `/api/v1/flows` | Simpan/update flow (`{ "dsl_yaml": "...", "enabled": true }`). Memvalidasi YAML & DAG (`400 Bad Request` jika cyclic/invalid). |
| `GET` | `/api/v1/flows/{id}` | Detail satu flow beserta `dsl_yaml`. |
| `DELETE` | `/api/v1/flows/{id}` | Hapus flow beserta riwayat run-nya. |
| `POST` | `/api/v1/flows/{id}/run` | Eksekusi manual via `Scheduler` (`trigger_type = "manual"`); mengembalikan `FlowRunResult` (`409 Conflict` jika sedang berjalan dengan `skip_if_running`). |
| `POST` | `/api/v1/flows/{id}/nodes/{node_id}/run` | Eksekusi satu node secara terisolasi (opsional body `{ "dsl_yaml": "..." }`) dengan konteks dari environment default & hasil run terakhir. |
| `GET` | `/api/v1/flows/{id}/versions` | Daftar riwayat versi YAML flow (`StoredFlowVersion[]`). |
| `POST` | `/api/v1/flows/{id}/versions/{version_id}/restore` | Mengembalikan flow ke versi tertentu dan mencatat revisi baru. |
| `GET` | `/api/v1/flows/{id}/run/stream` | Server-Sent Events (SSE) live per-node progress (`run_started`, `node_started`, `node_finished`, `run_finished`, atau event `run_error`). |
| `GET` | `/api/v1/flows/{id}/runs?limit=20` | Daftar riwayat eksekusi flow (`limit` 1..200). |
| `GET` | `/api/v1/flows/{id}/metrics?hours=24` | Metrik observabilitas flow dalam window waktu (`hours` 1..2160): `uptime_pct`, `total_runs`, `passed_runs`, `failed_runs`, `p50_ms`, `p95_ms`, dan `avg_ms`. |
| `GET` | `/api/v1/runs/{run_id}` | Detail lengkap `FlowRunResult` termasuk assertion outcomes (`expected` vs `actual`) dan payload ter-redaksi. |
| `GET` | `/api/v1/incidents` | Daftar insiden (`?limit=50&include_resolved=true`) beserta kronologi update. |
| `POST` | `/api/v1/incidents` | Membuat insiden manual (`flow_id`, `title`, `severity`, `message`). |
| `POST` | `/api/v1/incidents/{id}/updates` | Menambahkan update status insiden (`investigating`, `identified`, `monitoring`, `resolved`) dan pesan. |
| `DELETE` | `/api/v1/incidents/{id}` | Menghapus insiden. |
| `GET` | `/api/v1/status/config` | Mengambil konfigurasi branding `/status` (`title`, `description`, `logo_url`, `show_incidents`). |
| `POST` | `/api/v1/status/config` | Menyimpan konfigurasi branding `/status`. |
| `GET` | `/api/v1/observability/config` | Mengambil konfigurasi tracing (`trace_url_template`). |
| `POST` | `/api/v1/observability/config` | Menyimpan template URL tracer (`https://.../trace/{{trace_id}}`). |
| `GET` | `/api/v1/audit` | Daftar audit log mutasi (`?limit=100&resource_type=...`). |
| `GET` | `/api/v1/alerts/channels` | Daftar channel alert tersimpan. |
| `POST` | `/api/v1/alerts/channels` | Simpan/update channel (`id`, `name`, `channel_type`, `config_json`, `enabled`). |
| `DELETE` | `/api/v1/alerts/channels/{id}` | Hapus channel alert. |
| `GET` | `/api/v1/alerts/rules` | Daftar seluruh alert rule. |
| `POST` | `/api/v1/alerts/rules` | Simpan/update aturan alert (`id`, `flow_id`, `channel_id`, `consecutive_failures_threshold`, `enabled`). |
| `DELETE` | `/api/v1/alerts/rules/{id}` | Hapus alert rule. |
| `GET` | `/api/v1/environments` | Daftar environment beserta `variables` dan `secret_keys` (nilai secret tidak pernah diekspos). |
| `POST` | `/api/v1/environments` | Simpan/update environment (`name`, `variables`, `secrets_patch`, `is_default`). |
| `DELETE` | `/api/v1/environments/{name}` | Hapus environment. |
| `GET` | `/api/v1/maintenance` | Daftar seluruh maintenance window (alert silence). |
| `POST` | `/api/v1/maintenance` | Simpan/update maintenance window (`id`, `name`, `flow_id` opsional, `starts_at`, `ends_at` RFC3339, `reason`, `enabled`). |
| `DELETE` | `/api/v1/maintenance/{id}` | Hapus maintenance window. |
| `GET` | `/metrics` | Metrik Prometheus Text Exposition (`veriknot_flow_up`, `veriknot_flow_uptime_ratio_24h`, `veriknot_flow_latency_p50_ms_24h`, `veriknot_flow_latency_p95_ms_24h`, `veriknot_flow_in_maintenance`). |

---

## Prometheus Scrape Config

```yaml
scrape_configs:
  - job_name: veriknot
    metrics_path: /metrics
    # authorization:
    #   credentials: "<VERIKNOT_ADMIN_TOKEN>"
    static_configs:
      - targets: ["127.0.0.1:8080"]
```
