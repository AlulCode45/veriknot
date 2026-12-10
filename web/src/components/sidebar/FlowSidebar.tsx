import { useMemo, useState } from 'react';
import { Activity, CheckCircle2, Clock, Plus, Search, Terminal, XCircle } from 'lucide-react';
import type { StoredFlow, StoredRunSummary } from '../../types';

interface FlowSidebarProps {
  flows: StoredFlow[];
  loading: boolean;
  selectedFlowId: string | null;
  runs: StoredRunSummary[];
  onSelectFlow: (flow: StoredFlow) => void;
  onNewFlow: () => void;
  onSelectRun: (runId: string) => void;
}

export function FlowSidebar({
  flows,
  loading,
  selectedFlowId,
  runs,
  onSelectFlow,
  onNewFlow,
  onSelectRun,
}: FlowSidebarProps) {
  const [filter, setFilter] = useState('');

  const filteredFlows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return flows;
    return flows.filter(
      (f) => f.name.toLowerCase().includes(q) || f.id.toLowerCase().includes(q)
    );
  }, [flows, filter]);

  const uptimePct = useMemo(() => {
    if (runs.length === 0) return null;
    const passed = runs.filter((r) => r.status === 'PASSED').length;
    return Math.round((passed / runs.length) * 100);
  }, [runs]);

  return (
    <aside
      className="flex w-72 shrink-0 flex-col border-r"
      style={{
        borderColor: 'var(--vk-border)',
        background: 'var(--vk-bg-panel)',
      }}
    >
      {/* Flows Header + Filter */}
      <div
        className="space-y-2 border-b p-2.5"
        style={{ borderColor: 'var(--vk-border)' }}
      >
        <div className="flex items-center justify-between">
          <span
            className="font-mono text-[10px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--vk-text-muted)' }}
          >
            Flows ({flows.length})
          </span>
          <button
            type="button"
            onClick={onNewFlow}
            aria-label="Create new flow"
            className="inline-flex items-center gap-1 border px-2 py-1 text-[11px] font-medium hover:opacity-90"
            style={{
              borderColor: 'var(--vk-border)',
              background: 'var(--vk-bg-elevated)',
              color: 'var(--vk-text-primary)',
              borderRadius: 'var(--vk-radius-sm)',
            }}
          >
            <Plus className="h-3 w-3" /> New
          </button>
        </div>

        <div
          className="flex items-center gap-1.5 border px-2 py-1"
          style={{
            borderColor: 'var(--vk-border)',
            background: 'var(--vk-bg-input)',
            borderRadius: 'var(--vk-radius-sm)',
          }}
        >
          <Search className="h-3 w-3 shrink-0" style={{ color: 'var(--vk-text-muted)' }} />
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter flows..."
            aria-label="Filter flows"
            className="w-full bg-transparent text-xs focus:outline-none"
            style={{ color: 'var(--vk-text-primary)' }}
          />
        </div>
      </div>

      {/* Flow List */}
      <div className="flex-1 space-y-1 overflow-y-auto p-2">
        {loading ? (
          <div className="space-y-1.5 p-1" aria-label="Loading flows">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-12 animate-pulse border"
                style={{
                  borderColor: 'var(--vk-border)',
                  background: 'var(--vk-bg-elevated)',
                  borderRadius: 'var(--vk-radius-sm)',
                }}
              />
            ))}
          </div>
        ) : filteredFlows.length === 0 ? (
          <div
            className="space-y-2 border p-3 text-[11px]"
            style={{
              borderColor: 'var(--vk-border)',
              background: 'var(--vk-bg-input)',
              borderRadius: 'var(--vk-radius-sm)',
              color: 'var(--vk-text-secondary)',
            }}
          >
            <div className="flex items-center gap-1.5 font-mono font-semibold">
              <Terminal className="h-3.5 w-3.5" style={{ color: 'var(--vk-accent)' }} />
              <span>No flows found</span>
            </div>
            <p style={{ color: 'var(--vk-text-muted)' }}>
              Click <strong>New</strong> or run a flow from CLI:
            </p>
            <pre
              className="overflow-x-auto border p-1.5 font-mono text-[10px]"
              style={{
                borderColor: 'var(--vk-border)',
                background: 'var(--vk-bg-panel)',
                borderRadius: 'var(--vk-radius-sm)',
              }}
            >
              veriknot run examples/http-health.veriknot.yaml
            </pre>
          </div>
        ) : (
          filteredFlows.map((flow) => {
            const active = selectedFlowId === flow.id;
            return (
              <button
                key={flow.id}
                type="button"
                onClick={() => onSelectFlow(flow)}
                className="w-full border px-2.5 py-2 text-left transition-colors"
                style={{
                  borderColor: active ? 'var(--vk-accent)' : 'transparent',
                  background: active ? 'var(--vk-accent-subtle)' : 'transparent',
                  borderRadius: 'var(--vk-radius-sm)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="truncate text-xs font-medium"
                    style={{ color: 'var(--vk-text-primary)' }}
                  >
                    {flow.name}
                  </span>
                  <span
                    className="shrink-0 font-mono text-[10px]"
                    style={{
                      color: flow.enabled ? 'var(--vk-pass)' : 'var(--vk-text-muted)',
                    }}
                  >
                    {flow.enabled ? 'ON' : 'OFF'}
                  </span>
                </div>
                <div
                  className="mt-0.5 flex items-center justify-between font-mono text-[10px]"
                  style={{ color: 'var(--vk-text-muted)' }}
                >
                  <span className="truncate">{flow.id}</span>
                  <span className="inline-flex items-center gap-1 shrink-0">
                    <Clock className="h-2.5 w-2.5" />
                    {flow.cron_expr ?? 'manual'}
                  </span>
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Recent Runs + Sparkline Ticks */}
      <div
        className="border-t p-2.5"
        style={{ borderColor: 'var(--vk-border)', background: 'var(--vk-bg-elevated)' }}
      >
        <div className="mb-2 flex items-center justify-between">
          <span
            className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--vk-text-muted)' }}
          >
            <Activity className="h-3 w-3" /> Recent Runs
          </span>
          {uptimePct !== null && (
            <span
              className="font-mono text-[10px] font-semibold tabular-nums"
              style={{ color: uptimePct >= 95 ? 'var(--vk-pass)' : 'var(--vk-pending)' }}
            >
              {uptimePct}% up
            </span>
          )}
        </div>

        {/* Mini Sparkline Strip */}
        {runs.length > 0 && (
          <div className="mb-2 flex h-3 items-end gap-0.5" aria-label="Recent run status sparkline">
            {runs
              .slice(0, 20)
              .reverse()
              .map((r) => (
                <span
                  key={r.id}
                  title={`${r.status} (${r.duration_ms} ms)`}
                  className="flex-1"
                  style={{
                    height: r.status === 'PASSED' ? '100%' : '65%',
                    background: r.status === 'PASSED' ? 'var(--vk-pass)' : 'var(--vk-fail)',
                    borderRadius: 1,
                  }}
                />
              ))}
          </div>
        )}

        <div className="max-h-40 space-y-1 overflow-y-auto">
          {runs.length === 0 ? (
            <div className="py-2 text-[11px]" style={{ color: 'var(--vk-text-muted)' }}>
              No runs recorded yet.
            </div>
          ) : (
            runs.map((r) => {
              const pass = r.status === 'PASSED';
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => onSelectRun(r.id)}
                  className="flex w-full items-center justify-between border px-2 py-1 text-left font-mono text-[10px] hover:opacity-90"
                  style={{
                    borderColor: 'var(--vk-border)',
                    background: 'var(--vk-bg-panel)',
                    borderRadius: 'var(--vk-radius-sm)',
                  }}
                >
                  <span
                    className="inline-flex items-center gap-1 font-semibold"
                    style={{ color: pass ? 'var(--vk-pass)' : 'var(--vk-fail)' }}
                  >
                    {pass ? (
                      <CheckCircle2 className="h-3 w-3" />
                    ) : (
                      <XCircle className="h-3 w-3" />
                    )}
                    {r.status}
                  </span>
                  <span className="tabular-nums" style={{ color: 'var(--vk-text-secondary)' }}>
                    {r.duration_ms} ms
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </aside>
  );
}
