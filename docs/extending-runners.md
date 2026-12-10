# Extending VeriKnot (Runners & Assertions)

Panduan singkat untuk menambahkan jenis **Node Runner** baru (mis. CLI, GraphQL, WebSocket, atau adapter Pest/Pytest) maupun **Assertion Evaluator** baru.

---

## 1. Menambah NodeRunner Baru

1. Buat modul baru di `crates/veriknot-runners/src/` (misal `cli.rs`) dan implementasikan trait `NodeRunner`:

```rust
use crate::NodeRunner;
use anyhow::Result;
use async_trait::async_trait;
use veriknot_core::{ExecutionContext, NodeOutput, NodeSpec};

pub struct CliActRunner;

#[async_trait]
impl NodeRunner for CliActRunner {
    fn node_type(&self) -> &'static str {
        "cli_act"
    }

    async fn execute(&self, node: &NodeSpec, ctx: &ExecutionContext) -> Result<NodeOutput> {
        // 1. Parse node.config
        // 2. Interpolate input menggunakan ctx.interpolate_str() / ctx.interpolate_json()
        // 3. Jalankan aksi & ukur latency_ms
        // 4. Kembalikan NodeOutput (jangan lupa batas ukuran payload jika besar)
        todo!()
    }
}
```

2. Daftarkan `node_type` baru di `FlowExecutor::execute_single_attempt()` pada `crates/veriknot-runners/src/executor.rs`.
3. Tambahkan unit/integration test di `crates/veriknot-runners/src/lib.rs`.
4. Dokumentasikan `type` node baru dan field `config`-nya di [DSL Reference](dsl-reference.md) serta catat di [CHANGELOG.md](../CHANGELOG.md).

---

## 2. Menambah Assertion Evaluator Baru

1. Tambahkan cabang baru pada `match rule.kind.as_str()` di `crates/veriknot-core/src/assertions.rs`.
2. Pastikan evaluator:
   - Mengembalikan `AssertionOutcome` dengan `passed`, `expected`, `actual`, dan `message` yang jelas.
   - **Tidak pernah panic** jika input/syntax dari user tidak valid (kembalikan `passed: false` dengan pesan error yang informatif).
3. Jika evaluator membutuhkan validasi sintaks saat `veriknot validate` (seperti `regex`), tambahkan pengecekan di `validate_flow()` pada `crates/veriknot-core/src/lib.rs`.
4. Tambahkan unit test di `crates/veriknot-core/src/lib.rs` dan perbarui [DSL Reference](dsl-reference.md).
