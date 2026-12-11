# Storage, Cron Scheduler & Alerting

Dokumen ini menjelaskan implementasi `veriknot-storage`, `veriknot-scheduler`, dan `veriknot-notify` yang selesai pada Langkah 3.

---

## 1. Storage (`crates/veriknot-storage`)

`Storage::connect(database_url)` menggunakan **SQLite** via `sqlx` dengan konfigurasi otomatis:
- `PRAGMA journal_mode = WAL` (untuk file DB; `Memory` untuk `sqlite::memory:`)
- `PRAGMA busy_timeout = 5000`
- `PRAGMA foreign_keys = ON`

### Tabel Utama (`src/schema.rs`)
- `flows` — Menyimpan `dsl_yaml`, `cron_expr`, `overlap_policy`, dan status `enabled`.
- `flow_runs` — Menyimpan ringkasan run dan `result_json` lengkap (diindeks pada `(flow_id, started_at DESC)`).
- `alert_channels` — Konfigurasi channel notifikasi (`webhook`, `discord`, `telegram`, `slack`, `email`).
- `alert_rules` — Aturan per flow (`consecutive_failures_threshold`, `consecutive_failures_count`, `last_state`).
- `alert_events` — Audit log setiap notifikasi `FAILURE` / `RECOVERY` yang terkirim.
- `environments` — Variabel environment (`variables_json`) dan secret terenkripsi **AES-256-GCM** (`secrets_encrypted_blob` menggunakan `VERIKNOT_MASTER_KEY` atau `~/.veriknot/master.key`).

### Retensi Data
`storage.prune_old_runs(retention_days)` menghapus riwayat `flow_runs` yang lebih tua dari `retention_days` (default `30` hari oleh scheduler tiap 1 jam).

---

## 2. Cron Scheduler (`crates/veriknot-scheduler`)

- **Cron Normalization:** `normalize_cron_expr()` menerima format standar 5-field (`*/1 * * * *`) maupun 6-field dengan detik (`*/10 * * * * *`).
- **Overlap Guard:** Jika `overlap_policy == "skip_if_running"`, scheduler melacak `running_flows` sehingga jadwal baru dilewati (`Ok(None)`) bila run sebelumnya masih berjalan.
- **Concurrency Limit:** Dibatasi oleh `tokio::sync::Semaphore` agar worker tidak membebani host.

---

## 3. Anti-Flaky Alerting (`crates/veriknot-notify`)

State machine `evaluate_alert_transition()` mencegah *alert fatigue*:
1. Saat run gagal (`Failed`/`Error`), `consecutive_failures_count` bertambah.
2. Selama `count < threshold`, state menjadi `PENDING` (tidak mengirim alert).
3. Saat `count >= threshold`, state berubah menjadi `ALERT_SENT` dan memancarkan event **`FAILURE`**.
4. Kegagalan beruntun berikutnya saat `ALERT_SENT` tidak mengirim alert duplikat.
5. Begitu run kembali `Passed`, state reset ke `PASS` dan memancarkan event **`RECOVERY`**.

### Konfigurasi JSON per Channel

- **Webhook (`webhook`):**
  ```json
  { "url": "https://example.com/hook", "headers": { "X-Token": "abc" } }
  ```
- **Discord (`discord`):**
  ```json
  { "webhook_url": "https://discord.com/api/webhooks/..." }
  ```
- **Telegram (`telegram`):**
  ```json
  { "bot_token": "123:ABC", "chat_id": "-100123456" }
  ```
  *(Opsional: `"api_base"` untuk custom/mock endpoint, default `https://api.telegram.org`.)*
- **Slack (`slack`):**
  ```json
  { "webhook_url": "https://hooks.slack.com/services/..." }
  ```
- **Email SMTP (`email`):**
  ```json
  { "smtp_host": "smtp.example.com", "smtp_port": 587, "from": "alerts@example.com", "to": "oncall@example.com", "use_tls": true }
  ```

---

## 4. Maintenance Windows (Alert Silence)

Tabel `maintenance_windows` menyimpan jendela pemeliharaan global (`flow_id = NULL`) maupun per-flow (`flow_id = "<id>"`). Saat jendela aktif (`enabled = 1` dan `starts_at <= now <= ends_at`), `Scheduler::process_alerts` tetap memperbarui state rule namun **menahan pengiriman notifikasi** ke channel dan mencatat `alert_events` dengan `delivery_status = "SUPPRESSED"`. Halaman status publik (`/status`) juga menandai flow terkait dengan badge `Maintenance`.
