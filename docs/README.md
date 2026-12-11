# VeriKnot Developer Documentation

Selamat datang di dokumentasi teknis **VeriKnot**. Dokumentasi ini dirancang agar konteks pengembangan tidak hilang, mudah dipahami oleh kontributor baru, dan selalu sinkron dengan kode sumber.

## Daftar Panduan

| Dokumen | Fokus |
|---|---|
| [Architecture Guide](architecture.md) | Struktur 7-crate Cargo workspace, frontend `web/`, alur eksekusi Hybrid AAA DAG, dan pipeline redaksi secret. |
| [DSL Reference (`.veriknot.yaml`)](dsl-reference.md) | Spesifikasi lengkap `schema_version: 1`, node types, `extract`, 7 evaluator assertion MVP, port routing, dan interpolasi `{{...}}`. |
| [CLI Reference](cli-reference.md) | Panduan perintah `veriknot validate`, `veriknot run`, dan `veriknot serve` beserta opsi dan exit code. |
| [REST API Reference](api-reference.md) | Daftar endpoint `/api/v1/...` untuk flow, run history, dan konfigurasi alert. |
| [Security & Hardening](security.md) | Admin token, CORS, penjaga SSRF, pembatasan eksekusi lokal, dan rekomendasi deployment. |
| [Storage, Scheduler & Alerts](storage-scheduler-alerts.md) | Skema SQLite WAL, Cron scheduler (`skip_if_running`), state machine anti-flaky, dan konfigurasi Webhook/Discord/Telegram. |
| [Extending Runners & Assertions](extending-runners.md) | Panduan langkah demi langkah menambah `NodeRunner` atau evaluator assertion baru di Rust. |
| [Contributing Guide](../CONTRIBUTING.md) | Setup lokal, aturan kualitas (`clippy -D warnings`, `cargo test`, `npm run build`), dan standar update dokumentasi. |
| [Changelog](../CHANGELOG.md) | Catatan perubahan fitur per milestone. |
