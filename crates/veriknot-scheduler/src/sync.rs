use anyhow::Result;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::watch;
use tracing::{info, warn};
use veriknot_core::{parse_flow_yaml, validate_flow};
use veriknot_storage::Storage;

/// Tracks previously synced YAML files (`path -> (raw_content, flow_id)`).
#[derive(Debug, Default)]
pub struct DirSyncState {
    pub files: HashMap<PathBuf, (String, String)>,
}

/// Summary of a single directory sync pass.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct SyncReport {
    pub upserted: usize,
    pub deleted: usize,
    pub errors: usize,
}

fn is_flow_file(path: &Path) -> bool {
    let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
        return false;
    };
    name.ends_with(".veriknot.yaml") || name.ends_with(".veriknot.yml")
}

fn collect_flow_files(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            let skip = path
                .file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| matches!(n, ".git" | "node_modules" | "target"));
            if !skip {
                collect_flow_files(&path, out);
            }
        } else if path.is_file() && is_flow_file(&path) {
            out.push(path);
        }
    }
}

/// Synchronize all `*.veriknot.yaml` / `*.veriknot.yml` files in `dir` into `storage`.
pub async fn sync_dir_once(
    dir: &Path,
    storage: &Storage,
    state: &mut DirSyncState,
    prune: bool,
) -> Result<SyncReport> {
    let mut report = SyncReport::default();
    if !dir.exists() {
        return Ok(report);
    }

    let mut discovered = Vec::new();
    collect_flow_files(dir, &mut discovered);
    discovered.sort();
    let seen: HashSet<PathBuf> = discovered.iter().cloned().collect();

    for path in discovered {
        let Ok(raw) = std::fs::read_to_string(&path) else {
            report.errors += 1;
            continue;
        };
        if state.files.get(&path).is_some_and(|(prev, _)| prev == &raw) {
            continue;
        }
        let spec = match parse_flow_yaml(&raw) {
            Ok(s) => s,
            Err(e) => {
                warn!(path = %path.display(), "GitOps sync: invalid YAML: {e}");
                report.errors += 1;
                continue;
            }
        };
        if let Err(e) = validate_flow(&spec) {
            warn!(path = %path.display(), "GitOps sync: invalid DAG: {e}");
            report.errors += 1;
            continue;
        }
        let enabled = spec.schedule.is_some();
        storage.upsert_flow(&spec, &raw, enabled).await?;
        info!(flow_id = %spec.id, path = %path.display(), enabled, "GitOps synced flow");
        state.files.insert(path, (raw, spec.id));
        report.upserted += 1;
    }

    let removed: Vec<(PathBuf, String)> = state
        .files
        .iter()
        .filter(|(p, _)| !seen.contains(*p))
        .map(|(p, (_, fid))| (p.clone(), fid.clone()))
        .collect();

    for (path, flow_id) in removed {
        state.files.remove(&path);
        if prune && storage.delete_flow(&flow_id).await? {
            info!(flow_id = %flow_id, path = %path.display(), "GitOps pruned removed flow");
            report.deleted += 1;
        }
    }

    Ok(report)
}

/// Continuously watch `dir` on `interval` until `shutdown_rx` signals `true`.
pub async fn watch_flows_dir(
    dir: PathBuf,
    storage: Arc<Storage>,
    prune: bool,
    interval: Duration,
    mut shutdown_rx: watch::Receiver<bool>,
) {
    let mut state = DirSyncState::default();
    if let Err(e) = sync_dir_once(&dir, &storage, &mut state, prune).await {
        warn!(dir = %dir.display(), "Initial GitOps directory sync failed: {e}");
    }

    let mut ticker = tokio::time::interval(interval);
    ticker.tick().await;
    loop {
        tokio::select! {
            _ = ticker.tick() => {
                if let Err(e) = sync_dir_once(&dir, &storage, &mut state, prune).await {
                    warn!(dir = %dir.display(), "GitOps directory sync failed: {e}");
                }
            }
            _ = shutdown_rx.changed() => {
                if *shutdown_rx.borrow() {
                    info!("GitOps folder watcher shutting down");
                    break;
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn tc016_gitops_watch_dir_syncs_updates_and_prunes_flows() {
        let storage = Storage::in_memory().await.unwrap();
        let dir = std::env::temp_dir().join(format!(
            "veriknot-gitops-test-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(dir.join("sub")).unwrap();

        let flow_path = dir.join("sub/health.veriknot.yaml");
        let bad_path = dir.join("broken.veriknot.yaml");
        std::fs::write(
            &flow_path,
            r#"
schema_version: 1
id: gitops-health
name: "GitOps Health v1"
schedule:
  cron: "*/5 * * * *"
nodes:
  - id: a
    type: arrange
    config:
      vars: { ok: "1" }
edges: []
"#,
        )
        .unwrap();
        std::fs::write(&bad_path, "not: valid: yaml: [").unwrap();

        let mut state = DirSyncState::default();
        let r1 = sync_dir_once(&dir, &storage, &mut state, true).await.unwrap();
        assert_eq!(r1.upserted, 1);
        assert_eq!(r1.errors, 1);
        let stored = storage.get_flow("gitops-health").await.unwrap().unwrap();
        assert_eq!(stored.name, "GitOps Health v1");
        assert!(stored.enabled);

        // Unchanged pass does nothing for the valid file
        let r2 = sync_dir_once(&dir, &storage, &mut state, true).await.unwrap();
        assert_eq!(r2.upserted, 0);

        // Update file -> hot reloaded
        std::fs::write(
            &flow_path,
            r#"
schema_version: 1
id: gitops-health
name: "GitOps Health v2"
nodes:
  - id: a
    type: arrange
    config:
      vars: { ok: "2" }
edges: []
"#,
        )
        .unwrap();
        let r3 = sync_dir_once(&dir, &storage, &mut state, true).await.unwrap();
        assert_eq!(r3.upserted, 1);
        let stored2 = storage.get_flow("gitops-health").await.unwrap().unwrap();
        assert_eq!(stored2.name, "GitOps Health v2");
        assert!(!stored2.enabled);

        // Remove file with prune = true -> deleted from storage
        std::fs::remove_file(&flow_path).unwrap();
        let r4 = sync_dir_once(&dir, &storage, &mut state, true).await.unwrap();
        assert_eq!(r4.deleted, 1);
        assert!(storage.get_flow("gitops-health").await.unwrap().is_none());

        let _ = std::fs::remove_dir_all(&dir);
    }
}
