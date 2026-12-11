import { useEffect, useMemo, useState } from 'react';
import { History, RotateCcw, X } from 'lucide-react';
import { api } from '../../api';
import type { StoredFlow, StoredFlowVersion } from '../../types';

interface VersionHistoryModalProps {
  open: boolean;
  flowId: string | null;
  currentYaml: string;
  onClose: () => void;
  onRestored: (flow: StoredFlow) => void;
  onToast: (tone: 'success' | 'error' | 'info', message: string) => void;
}

interface DiffLine {
  kind: 'same' | 'add' | 'del';
  text: string;
}

function computeLineDiff(beforeText: string, afterText: string): DiffLine[] {
  const a = beforeText.split('\n');
  const b = afterText.split('\n');
  const n = a.length;
  const m = b.length;
  if (n * m > 40000) {
    return [
      ...a.map((text) => ({ kind: 'del' as const, text })),
      ...b.map((text) => ({ kind: 'add' as const, text })),
    ];
  }
  const dp: number[][] = Array.from({ length: n + 1 }, () => Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? 1 + dp[i + 1][j + 1] : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ kind: 'same', text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ kind: 'del', text: a[i] });
      i++;
    } else {
      out.push({ kind: 'add', text: b[j] });
      j++;
    }
  }
  while (i < n) out.push({ kind: 'del', text: a[i++] });
  while (j < m) out.push({ kind: 'add', text: b[j++] });
  return out;
}

export function VersionHistoryModal({
  open,
  flowId,
  currentYaml,
  onClose,
  onRestored,
  onToast,
}: VersionHistoryModalProps) {
  const [versions, setVersions] = useState<StoredFlowVersion[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [restoring, setRestoring] = useState(false);

  useEffect(() => {
    if (!open || !flowId) return;
    setLoading(true);
    api
      .listFlowVersions(flowId, 50)
      .then((list) => {
        setVersions(list);
        setSelectedId(list[0]?.id ?? null);
      })
      .catch((err) => onToast('error', String(err)))
      .finally(() => setLoading(false));
  }, [open, flowId, onToast]);

  const selected = useMemo(
    () => versions.find((v) => v.id === selectedId) ?? versions[0] ?? null,
    [versions, selectedId]
  );

  const diffLines = useMemo(() => {
    if (!selected) return [];
    return computeLineDiff(selected.dsl_yaml, currentYaml);
  }, [selected, currentYaml]);

  if (!open) return null;

  const handleRestore = async () => {
    if (!flowId || !selected) return;
    setRestoring(true);
    try {
      const updated = await api.restoreFlowVersion(flowId, selected.id);
      onRestored(updated);
      onToast('success', `Restored v${selected.version_number}`);
      onClose();
    } catch (err) {
      onToast('error', String(err));
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div
      className="fixed inset-0 flex items-center justify-center p-4"
      style={{ zIndex: 'var(--z-modal)', background: 'rgba(15, 18, 24, 0.5)' }}
      onClick={onClose}
    >
      <div
        className="flex h-[82vh] w-full max-w-5xl flex-col overflow-hidden border"
        style={{
          background: 'var(--surface-1)',
          borderColor: 'var(--border-strong)',
          borderRadius: 'var(--radius-panel)',
          boxShadow: 'var(--shadow-float)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between border-b px-4 py-3"
          style={{ borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-2">
            <History className="h-4 w-4" style={{ color: 'var(--accent)' }} />
            <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text)' }}>
              Flow Version History
            </h2>
            {flowId && (
              <span className="font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {flowId}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close version history"
            className="inline-flex h-7 w-7 items-center justify-center border"
            style={{
              background: 'var(--surface-2)',
              borderColor: 'var(--border)',
              color: 'var(--text-muted)',
              borderRadius: 'var(--radius-control)',
            }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[260px_1fr]">
          <div
            className="overflow-y-auto border-b p-2 md:border-b-0 md:border-r"
            style={{ borderColor: 'var(--border)', background: 'var(--surface-2)' }}
          >
            {loading ? (
              <p className="p-3 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                Loading versions...
              </p>
            ) : versions.length === 0 ? (
              <p className="p-3 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                No saved versions yet. Save the flow to create v1.
              </p>
            ) : (
              <div className="space-y-1">
                {versions.map((ver) => {
                  const active = selected?.id === ver.id;
                  return (
                    <button
                      key={ver.id}
                      type="button"
                      onClick={() => setSelectedId(ver.id)}
                      className="w-full border px-2.5 py-2 text-left transition-colors"
                      style={{
                        background: active ? 'var(--accent-soft)' : 'var(--surface-1)',
                        borderColor: active ? 'var(--accent)' : 'var(--border)',
                        borderRadius: 'var(--radius-control)',
                      }}
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className="font-mono text-[12px] font-semibold"
                          style={{ color: active ? 'var(--accent)' : 'var(--text)' }}
                        >
                          v{ver.version_number}
                        </span>
                        <span className="text-[11px]" style={{ color: 'var(--text-faint)' }}>
                          {new Date(ver.created_at).toLocaleString()}
                        </span>
                      </div>
                      {ver.change_note && (
                        <p className="mt-1 truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {ver.change_note}
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex min-h-0 flex-col">
            <div
              className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5"
              style={{ borderColor: 'var(--border)' }}
            >
              <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {selected
                  ? `Comparing v${selected.version_number} (removed) vs Current Editor YAML (added)`
                  : 'Select a version to inspect'}
              </div>
              <button
                type="button"
                disabled={!selected || restoring}
                onClick={handleRestore}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-white disabled:opacity-50"
                style={{
                  background: 'var(--accent)',
                  borderRadius: 'var(--radius-control)',
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {restoring ? 'Restoring...' : selected ? `Restore v${selected.version_number}` : 'Restore'}
              </button>
            </div>

            <div className="flex-1 overflow-auto p-3 font-mono text-[12px] leading-5">
              {selected ? (
                diffLines.map((line, idx) => {
                  const bg =
                    line.kind === 'add'
                      ? 'var(--pass-soft)'
                      : line.kind === 'del'
                      ? 'var(--fail-soft)'
                      : 'transparent';
                  const color =
                    line.kind === 'add'
                      ? 'var(--pass-strong)'
                      : line.kind === 'del'
                      ? 'var(--fail-strong)'
                      : 'var(--text)';
                  const prefix = line.kind === 'add' ? '+' : line.kind === 'del' ? '-' : ' ';
                  return (
                    <div
                      key={idx}
                      className="flex gap-2 px-2 whitespace-pre"
                      style={{ background: bg, color }}
                    >
                      <span className="w-3 select-none opacity-75">{prefix}</span>
                      <span>{line.text}</span>
                    </div>
                  );
                })
              ) : (
                <p style={{ color: 'var(--text-muted)' }}>No version selected.</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
