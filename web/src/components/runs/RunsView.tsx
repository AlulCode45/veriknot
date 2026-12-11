import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  Eye,
  Play,
  RefreshCw,
  Terminal,
  XCircle,
} from 'lucide-react';
import { api } from '../../api';
import { formatDuration, formatRelativeTime } from '../../lib/cronHuman';
import type { FlowMetrics, FlowRunResult, StoredRunSummary } from '../../types';
import { AlertTimeline } from './AlertTimeline';
import { DiffViewer } from './DiffViewer';
import { ResponseViewer } from './ResponseViewer';

interface RunsViewProps {
  flowId: string | null;
  runs: StoredRunSummary[];
  loading: boolean;
  error: string | null;
  selectedRun: FlowRunResult | null;
  onSelectRun: (runId: string) => void;
  onRunFlow: () => void;
  onRetryLoad: () => void;
  onShowOnCanvas: (run: FlowRunResult) => void;
}

export function RunsView({
  flowId,
  runs,
  loading,
  error,
  selectedRun,
  onSelectRun,
  onRunFlow,
  onRetryLoad,
  onShowOnCanvas,
}: RunsViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | 'PASSED' | 'FAILED'>('all');
  const [rangeFilter, setRangeFilter] = useState<'all' | '1h' | '24h'>('all');
  const [openNodeIds, setOpenNodeIds] = useState<Record<string, boolean>>({});
  const [metricsHours, setMetricsHours] = useState<24 | 168 | 720>(24);
  const [metrics, setMetrics] = useState<FlowMetrics | null>(null);
  const [traceUrlTemplate, setTraceUrlTemplate] = useState<string | null>(null);

  useEffect(() => {
    void api
      .getObservabilityConfig()
      .then((cfg) => setTraceUrlTemplate(cfg.trace_url_template ?? null))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!flowId) {
      setMetrics(null);
      return;
    }
    let cancelled = false;
    void api
      .getMetrics(flowId, metricsHours)
      .then((res) => {
        if (!cancelled) setMetrics(res);
      })
      .catch(() => {
        if (!cancelled) setMetrics(null);
      });
    return () => {
      cancelled = true;
    };
  }, [flowId, metricsHours, runs.length]);

  const filteredRuns = useMemo(() => {
    const now = Date.now();
    return runs.filter((r) => {
      if (statusFilter === 'PASSED' && r.status !== 'PASSED') return false;
      if (statusFilter === 'FAILED' && r.status === 'PASSED') return false;
      if (rangeFilter !== 'all') {
        const ageMs = now - new Date(r.started_at).getTime();
        const maxMs = rangeFilter === '1h' ? 3600_000 : 86400_000;
        if (ageMs > maxMs) return false;
      }
      return true;
    });
  }, [rangeFilter, runs, statusFilter]);

  const toggleNode = (id: string) => {
    setOpenNodeIds((prev) => ({ ...prev, [id]: !(prev[id] ?? true) }));
  };

  if (loading) {
    return (
      <div className="grid flex-1 grid-cols-12 gap-4 p-4">
        <div className="col-span-4 space-y-2">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-14 animate-pulse"
              style={{ background: 'var(--surface-2)', borderRadius: 'var(--radius-control)' }}
            />
          ))}
        </div>
        <div
          className="col-span-8 h-96 animate-pulse"
          style={{ background: 'var(--surface-2)', borderRadius: 'var(--radius-panel)' }}
        />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <AlertCircle className="h-7 w-7" style={{ color: 'var(--fail)' }} />
        <div className="text-[14px] font-semibold" style={{ color: 'var(--text)' }}>
          Could not load run history
        </div>
        <div className="max-w-md text-[12px]" style={{ color: 'var(--text-muted)' }}>
          {error}
        </div>
        <button
          type="button"
          onClick={onRetryLoad}
          className="inline-flex items-center gap-1.5 border px-3 py-1.5 text-[12px] font-medium"
          style={{
            background: 'var(--surface-1)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text)',
            borderRadius: 'var(--radius-control)',
          }}
        >
          <RefreshCw className="h-3.5 w-3.5" /> Retry
        </button>
      </div>
    );
  }

  if (runs.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <div
          className="w-full max-w-md space-y-4 border p-6"
          style={{
            background: 'var(--surface-1)',
            borderColor: 'var(--border)',
            borderRadius: 'var(--radius-panel)',
            boxShadow: 'var(--shadow-node)',
          }}
        >
          <div className="space-y-1">
            <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text)' }}>
              No runs yet
            </h2>
            <p className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
              Run the flow manually or wait for the next scheduled tick.
            </p>
          </div>
          <button
            type="button"
            onClick={onRunFlow}
            disabled={!flowId}
            className="inline-flex h-9 items-center gap-2 px-4 text-[13px] font-semibold disabled:opacity-50"
            style={{
              background: 'var(--accent)',
              color: 'var(--accent-fg)',
              borderRadius: 'var(--radius-control)',
            }}
          >
            <Play className="h-4 w-4 fill-current" /> Run flow
          </button>
          <div
            className="space-y-1 border p-2.5 font-mono text-[11px]"
            style={{
              background: 'var(--surface-2)',
              borderColor: 'var(--border)',
              borderRadius: 'var(--radius-control)',
              color: 'var(--text-muted)',
            }}
          >
            <div className="flex items-center gap-1.5 font-sans text-[11px] font-medium">
              <Terminal className="h-3.5 w-3.5" /> Or run from CLI
            </div>
            <div style={{ color: 'var(--text)' }}>
              veriknot run {flowId ?? 'flow'}.veriknot.yaml
            </div>
          </div>
        </div>
      </div>
    );
  }

  const maxNodeDuration = selectedRun
    ? Math.max(1, ...selectedRun.nodes.map((n) => n.duration_ms))
    : 1;

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      {metrics && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-2 text-[12px]"
          style={{ background: 'var(--surface-1)', borderColor: 'var(--border)' }}
        >
          <div className="flex flex-wrap items-center gap-5">
            <div className="flex items-center gap-1.5">
              <span style={{ color: 'var(--text-muted)' }}>Uptime</span>
              <span
                className="font-mono font-semibold tabular-nums"
                style={{
                  color:
                    metrics.uptime_pct === null
                      ? 'var(--text-muted)'
                      : metrics.uptime_pct >= 99
                        ? 'var(--pass-strong)'
                        : metrics.uptime_pct >= 90
                          ? 'var(--pending-strong)'
                          : 'var(--fail-strong)',
                }}
              >
                {metrics.uptime_pct !== null ? `${metrics.uptime_pct.toFixed(1)}%` : '—'}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span style={{ color: 'var(--text-muted)' }}>Total runs</span>
              <span className="font-mono font-semibold tabular-nums" style={{ color: 'var(--text)' }}>
                {metrics.total_runs}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span style={{ color: 'var(--text-muted)' }}>p50</span>
              <span className="font-mono font-semibold tabular-nums" style={{ color: 'var(--text)' }}>
                {metrics.p50_ms !== null ? `${metrics.p50_ms} ms` : '—'}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span style={{ color: 'var(--text-muted)' }}>p95</span>
              <span className="font-mono font-semibold tabular-nums" style={{ color: 'var(--text)' }}>
                {metrics.p95_ms !== null ? `${metrics.p95_ms} ms` : '—'}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span style={{ color: 'var(--text-muted)' }}>Avg</span>
              <span className="font-mono font-semibold tabular-nums" style={{ color: 'var(--text)' }}>
                {metrics.avg_ms !== null ? `${metrics.avg_ms} ms` : '—'}
              </span>
            </div>
          </div>
          <div
            className="inline-flex p-0.5 text-[11px]"
            style={{ background: 'var(--surface-2)', borderRadius: 'var(--radius-control)' }}
          >
            {(
              [
                { hours: 24, label: '24h' },
                { hours: 168, label: '7d' },
                { hours: 720, label: '30d' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.hours}
                type="button"
                onClick={() => setMetricsHours(opt.hours)}
                className="px-2 py-0.5 font-medium"
                style={{
                  background: metricsHours === opt.hours ? 'var(--surface-1)' : 'transparent',
                  color: metricsHours === opt.hours ? 'var(--text)' : 'var(--text-muted)',
                  borderRadius: 'var(--radius-chip)',
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="flex flex-1 overflow-hidden">
      {/* Left Run List */}
      <div
        className="flex w-80 shrink-0 flex-col border-r"
        style={{ background: 'var(--surface-1)', borderColor: 'var(--border)' }}
      >
        <div
          className="flex items-center justify-between gap-2 border-b p-2.5"
          style={{ borderColor: 'var(--border)' }}
        >
          <div
            className="inline-flex p-0.5 text-[11px]"
            style={{ background: 'var(--surface-2)', borderRadius: 'var(--radius-control)' }}
          >
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'PASSED', label: 'Passed' },
                { id: 'FAILED', label: 'Failed' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className="px-2 py-1 font-medium"
                style={{
                  background: statusFilter === f.id ? 'var(--surface-1)' : 'transparent',
                  color: statusFilter === f.id ? 'var(--text)' : 'var(--text-muted)',
                  borderRadius: 'var(--radius-chip)',
                }}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div
            className="inline-flex p-0.5 text-[11px]"
            style={{ background: 'var(--surface-2)', borderRadius: 'var(--radius-control)' }}
          >
            {(['all', '1h', '24h'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRangeFilter(r)}
                className="px-1.5 py-1 font-medium"
                style={{
                  background: rangeFilter === r ? 'var(--surface-1)' : 'transparent',
                  color: rangeFilter === r ? 'var(--text)' : 'var(--text-muted)',
                  borderRadius: 'var(--radius-chip)',
                }}
              >
                {r === 'all' ? 'All' : r}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 space-y-0.5 overflow-y-auto p-2">
          {filteredRuns.map((r) => {
            const active = selectedRun?.run_id === r.id;
            const pass = r.status === 'PASSED';
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => onSelectRun(r.id)}
                className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left transition-colors"
                style={{
                  background: active ? 'var(--accent-soft)' : 'transparent',
                  borderLeft: active ? '2px solid var(--accent)' : '2px solid transparent',
                  borderRadius: '0 var(--radius-control) var(--radius-control) 0',
                }}
              >
                <div className="flex min-w-0 items-center gap-2">
                  {pass ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: 'var(--pass)' }} />
                  ) : (
                    <XCircle className="h-4 w-4 shrink-0" style={{ color: 'var(--fail)' }} />
                  )}
                  <div className="min-w-0">
                    <div className="text-[12px] font-semibold" style={{ color: 'var(--text)' }}>
                      {pass ? 'Passed' : 'Failed'}
                    </div>
                    <div
                      className="text-[11px]"
                      style={{ color: 'var(--text-muted)' }}
                      title={new Date(r.started_at).toLocaleString()}
                    >
                      {formatRelativeTime(r.started_at)} &middot;{' '}
                      {r.trigger_type === 'manual' ? 'Manual' : 'Scheduled'}
                    </div>
                  </div>
                </div>
                <span
                  className="font-mono text-[11px] tabular-nums"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {formatDuration(r.duration_ms)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Right Run Detail */}
      <div className="flex-1 overflow-y-auto p-5">
        {!selectedRun ? (
          <div className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
            Select a run from the list to inspect step timing, assertions, and response payloads.
          </div>
        ) : (
          <div className="mx-auto max-w-4xl space-y-4">
            {/* Run Summary Header */}
            <div
              className="flex flex-wrap items-center justify-between gap-3 border p-4"
              style={{
                background: 'var(--surface-1)',
                borderColor: 'var(--border)',
                borderRadius: 'var(--radius-panel)',
              }}
            >
              <div className="flex items-center gap-3">
                <span
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[13px] font-semibold"
                  style={{
                    background:
                      selectedRun.status === 'PASSED' ? 'var(--pass-soft)' : 'var(--fail-soft)',
                    color:
                      selectedRun.status === 'PASSED' ? 'var(--pass-strong)' : 'var(--fail-strong)',
                    borderRadius: 'var(--radius-control)',
                  }}
                >
                  {selectedRun.status === 'PASSED' ? (
                    <CheckCircle2 className="h-4 w-4" />
                  ) : (
                    <XCircle className="h-4 w-4" />
                  )}
                  {selectedRun.status === 'PASSED' ? 'Run passed' : 'Run failed'}
                </span>
                <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                  <span className="font-mono tabular-nums" style={{ color: 'var(--text)' }}>
                    {formatDuration(selectedRun.duration_ms)}
                  </span>{' '}
                  &middot; {new Date(selectedRun.started_at).toLocaleString()}
                  {selectedRun.trace_id && (
                    <span className="ml-2 inline-flex items-center gap-1.5">
                      <span>&middot; Trace</span>
                      <code
                        className="border px-1.5 py-0.5 font-mono text-[11px]"
                        style={{
                          background: 'var(--surface-2)',
                          borderColor: 'var(--border)',
                          color: 'var(--text)',
                          borderRadius: 'var(--radius-chip)',
                        }}
                      >
                        {selectedRun.trace_id.slice(0, 12)}
                      </code>
                      <button
                        type="button"
                        onClick={() => void navigator.clipboard?.writeText(selectedRun.trace_id ?? '')}
                        title="Copy full trace ID"
                        aria-label="Copy trace ID"
                        className="inline-flex h-5 w-5 items-center justify-center border"
                        style={{
                          background: 'var(--surface-2)',
                          borderColor: 'var(--border)',
                          color: 'var(--text-muted)',
                          borderRadius: 'var(--radius-chip)',
                        }}
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                      {traceUrlTemplate && (
                        <a
                          href={traceUrlTemplate.replace('{{trace_id}}', selectedRun.trace_id)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-medium hover:underline"
                          style={{ color: 'var(--accent)' }}
                        >
                          View trace <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </span>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => onShowOnCanvas(selectedRun)}
                className="inline-flex items-center gap-1.5 border px-3 py-1.5 text-[12px] font-medium"
                style={{
                  background: 'var(--surface-2)',
                  borderColor: 'var(--border)',
                  color: 'var(--text)',
                  borderRadius: 'var(--radius-control)',
                }}
              >
                <Eye className="h-3.5 w-3.5" /> Show on canvas
              </button>
            </div>

            {/* Alert Progression Timeline */}
            <AlertTimeline status={selectedRun.status} timestampIso={selectedRun.finished_at} />

            {/* Per-Node Waterfall & Details */}
            <div className="space-y-2.5">
              {selectedRun.nodes.map((node) => {
                const isOpen = openNodeIds[node.node_id] ?? true;
                const pct = Math.max(4, Math.round((node.duration_ms / maxNodeDuration) * 100));
                const pass = node.status === 'PASSED';
                return (
                  <div
                    key={node.node_id}
                    className="overflow-hidden border"
                    style={{
                      background: 'var(--surface-1)',
                      borderColor: 'var(--border)',
                      borderRadius: 'var(--radius-control)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => toggleNode(node.node_id)}
                      className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left"
                    >
                      <div className="flex items-center gap-2">
                        {isOpen ? (
                          <ChevronDown className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                        ) : (
                          <ChevronRight className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                        )}
                        {pass ? (
                          <CheckCircle2 className="h-4 w-4" style={{ color: 'var(--pass)' }} />
                        ) : (
                          <XCircle className="h-4 w-4" style={{ color: 'var(--fail)' }} />
                        )}
                        <span className="font-mono text-[13px] font-semibold" style={{ color: 'var(--text)' }}>
                          {node.node_id}
                        </span>
                      </div>

                      <div className="flex items-center gap-3">
                        <div
                          className="hidden h-2 w-32 overflow-hidden sm:block"
                          style={{ background: 'var(--surface-2)', borderRadius: 4 }}
                        >
                          <div
                            className="h-full"
                            style={{
                              width: `${pct}%`,
                              background: pass ? 'var(--pass)' : 'var(--fail)',
                            }}
                          />
                        </div>
                        <span
                          className="w-16 text-right font-mono text-[12px] tabular-nums"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {node.duration_ms} ms
                        </span>
                      </div>
                    </button>

                    {isOpen && (
                      <div
                        className="space-y-3 border-t p-3.5"
                        style={{ borderColor: 'var(--border)', background: 'var(--bg-canvas)' }}
                      >
                        {node.error && (
                          <div
                            className="border p-2.5 font-mono text-[12px]"
                            style={{
                              background: 'var(--fail-soft)',
                              borderColor: 'var(--fail)',
                              color: 'var(--fail-strong)',
                              borderRadius: 'var(--radius-control)',
                            }}
                          >
                            {node.error}
                          </div>
                        )}

                        {node.assertions.length > 0 && (
                          <div className="space-y-2">
                            {node.assertions.map((a, idx) => (
                              <div key={idx} className="space-y-1.5">
                                <div className="flex items-center justify-between gap-2 text-[12px]">
                                  <span className="inline-flex items-center gap-1.5 font-medium">
                                    {a.passed ? (
                                      <CheckCircle2 className="h-3.5 w-3.5" style={{ color: 'var(--pass)' }} />
                                    ) : (
                                      <XCircle className="h-3.5 w-3.5" style={{ color: 'var(--fail)' }} />
                                    )}
                                    <span style={{ color: 'var(--text)' }}>{a.assertion_type}</span>
                                    <span style={{ color: 'var(--text-muted)' }}>{a.message}</span>
                                  </span>
                                </div>
                                {!a.passed && <DiffViewer outcome={a} />}
                              </div>
                            ))}
                          </div>
                        )}

                        {node.output && <ResponseViewer output={node.output} />}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
      </div>
    </div>
  );
}
