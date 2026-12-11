# CLI Reference (`veriknot`)

Binary `veriknot` berada di crate `crates/veriknot-cli`.

---

## 0. `veriknot init`

Membuat file starter `.veriknot.yaml` dari template bawaan (`http`, `auth-chain`, `cli`, `adapter`, `graphql-ws`, `browser`).

```bash
veriknot init [OUTPUT] [--template <TEMPLATE>] [--force] [--list]
```

### Opsi
- `[OUTPUT]`: Path file tujuan (default: `flow.veriknot.yaml`).
- `--template <TEMPLATE>`: Pilihan template (`http`, `auth-chain`, `cli`, `adapter`, `graphql-ws`, `browser`; default: `http`).
- `--force`: Menimpa file jika sudah ada.
- `--list`: Menampilkan daftar seluruh template bawaan beserta deskripsinya.

### Contoh
```bash
veriknot init --list
veriknot init api-check.veriknot.yaml --template auth-chain
veriknot init disk-check.veriknot.yaml --template cli
```

---

## 0b. `veriknot import`

Mengimpor perintah `cURL` atau spesifikasi **OpenAPI 3.x** (YAML/JSON) menjadi file `.veriknot.yaml` yang tervalidasi.

```bash
veriknot import <FILE> --format <curl|openapi> [-o OUTPUT]
```

### Contoh
```bash
veriknot import request.sh --format curl -o login.veriknot.yaml
veriknot import openapi.yaml --format openapi -o api-smoke.veriknot.yaml
```

---

## 1. `veriknot validate`

Mem-parsing file `.veriknot.yaml`, memvalidasi `schema_version`, sintaks regex, dan topologi DAG (mendeteksi *cycle* atau edge ke node yang tidak ada) tanpa menjalankan request jaringan.

```bash
veriknot validate examples/http-health.veriknot.yaml
```

**Output Sukses (Exit Code `0`):**
```text
OK: 'Sample HTTP Health & Regex Check' (id: sample-http-health, 2 nodes) — topological order: arrange_target -> fetch_json
```

**Jika Gagal (Exit Code `1`):** Menampilkan pesan error spesifik ke `stderr`.

---

## 2. `veriknot run`

Mengeksekusi sebuah flow `.veriknot.yaml` satu kali dari terminal atau CI/CD pipeline.

```bash
veriknot run <FILE> [--json] [--env KEY=VALUE]...
```

### Opsi
- `<FILE>`: Path ke file `.veriknot.yaml`.
- `--json`: Mencetak output `FlowRunResult` lengkap dalam format JSON (berguna untuk integrasi CI/script).
- `--env KEY=VALUE`: Override atau menyuntikkan variabel environment (bisa diulang beberapa kali).

### Contoh
```bash
# Output ringkas untuk manusia
veriknot run examples/http-health.veriknot.yaml

# Dengan override environment & output JSON
veriknot run my-flow.veriknot.yaml --env BASE_URL=https://staging.example.com --json
```

### Exit Codes
- `0`: Semua node yang dieksekusi berstatus `Passed`.
- `1`: Ada node yang `Failed`, `Error`, atau file/DSL tidak valid.

---

## 3. `veriknot serve`

Menjalankan server HTTP Axum, embedded React Flow Studio, dan background Cron scheduler dalam satu binary. Jika database masih kosong, `examples/http-health.veriknot.yaml` otomatis di-seed sebagai contoh awal (dalam kondisi disabled).

```bash
veriknot serve --host 127.0.0.1 --port 8080 --db sqlite://veriknot.db --concurrency 16 [--disable-cli-runner] \
  [--admin-token <TOKEN>] [--block-private-networks] [--allow-host <HOST>]... [--cors-origin <ORIGIN>]... \
  [--watch-dir <DIR>] [--watch-dir-prune] [--retention-days 30]
```

Gunakan `--disable-cli-runner` saat menjalankan server di lingkungan bersama (*shared/untrusted*) untuk menonaktifkan eksekusi node `cli_act`.

### Opsi GitOps & Retensi
- `--watch-dir <DIR>` (atau env `VERIKNOT_WATCH_DIR`): memantau direktori `*.veriknot.yaml` / `*.veriknot.yml` setiap 5 detik dan otomatis melakukan sinkronisasi ke SQLite (hot reload).
- `--watch-dir-prune`: menghapus flow di database saat file YAML-nya dihapus dari `--watch-dir`.
- `--retention-days <N>` (atau env `VERIKNOT_RETENTION_DAYS`, default `30`): masa simpan riwayat run sebelum dibersihkan otomatis oleh scheduler.

### Opsi keamanan
- `--admin-token <TOKEN>` (atau env `VERIKNOT_ADMIN_TOKEN`): mewajibkan token untuk semua `/api/*` kecuali health, status publik, dan auth. Lihat [Security & Hardening](security.md).
- `--cookie-secure` (atau env `VERIKNOT_COOKIE_SECURE`): menyertakan flag `Secure` pada cookie sesi (aktifkan di balik reverse proxy HTTPS).
- `--block-private-networks`: menolak target loopback/privat/link-local pada `http_act`, `graphql_act`, `ws_act`, dan navigasi `browser_act`.
- `--allow-host <HOST>`: mengecualikan host dari `--block-private-networks` (bisa diulang).
- `--cors-origin <ORIGIN>`: mengizinkan origin lintas-domain (bisa diulang). Default: same-origin saja.
