# CLI Reference (`veriknot`)

Binary `veriknot` berada di crate `crates/veriknot-cli`.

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
veriknot serve --host 127.0.0.1 --port 8080 --db sqlite://veriknot.db --concurrency 16 [--disable-cli-runner]
```

Gunakan `--disable-cli-runner` saat menjalankan server di lingkungan bersama (*shared/untrusted*) untuk menonaktifkan eksekusi node `cli_act`.
