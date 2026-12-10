# Contributing to VeriKnot

Terima kasih sudah tertarik berkontribusi ke **VeriKnot**! Proyek ini berlisensi **MIT** dan dirancang agar mudah dipahami serta dikembangkan bersama.

---

## 1. Setup Lingkungan Lokal

### Prasyarat
- **Rust** (`rustup` stable, `cargo` & `clippy`)
- **Node.js** (`v20+` direkomendasikan) & `npm`

### Menjalankan Test & Build
```bash
# 1. Cek lint Rust secara ketat (harus 0 warnings)
cargo clippy --workspace --all-targets -- -D warnings

# 2. Jalankan seluruh unit & integration test Rust
cargo test --workspace

# 3. Coba validasi contoh flow via CLI
cargo run -p veriknot-cli -- validate examples/http-health.veriknot.yaml

# 4. Build frontend React
cd web && npm install && npm run build
```

---

## 2. Alur Kerja & Standar Kualitas

Setiap perubahan fitur atau perbaikan bug mengikuti siklus:
1. **Plan & Implement:** Buat perubahan kecil yang terfokus dan sertakan unit/integration test.
2. **Quality Gate:** Pastikan `cargo clippy --workspace --all-targets -- -D warnings` dan `cargo test --workspace` lulus tanpa error/warning.
3. **Wajib Update Dokumentasi:**
   - Jika menambah/mengubah DSL `.veriknot.yaml` atau evaluator -> update [docs/dsl-reference.md](docs/dsl-reference.md).
   - Jika menambah/mengubah perintah CLI -> update [docs/cli-reference.md](docs/cli-reference.md).
   - Jika menambah crate/modul/runner baru -> update [docs/architecture.md](docs/architecture.md).
   - Selalu catat ringkasan perubahan di [CHANGELOG.md](CHANGELOG.md) di bawah `[Unreleased]`.

---

## 3. Konvensi Commit

Gunakan format Conventional Commits:
- `feat: ...` untuk fitur baru
- `fix: ...` untuk perbaikan bug
- `docs: ...` untuk perubahan dokumentasi
- `chore: ...` untuk maintenance/config
