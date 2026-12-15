import { useEffect, useMemo, useRef, useState } from 'react';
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
  Search,
  Terminal,
  XCircle,
} from 'lucide-react';
import { api } from '../../api';
import { formatDuration, formatRelativeTime } from '../../lib/cronHuman';
import type { FlowMetrics, FlowRunResult, RunDiffResponse, StoredRunSummary } from '../../types';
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
  const [detailView, setDetailView] = useState<'steps' | 'logs' | 'diff'>('steps');
  const [diffData, setDiffData] = useState<RunDiffResponse | null>(null);
  const [loadingDiff, setLoadingDiff] = useState(false);
  const [logLevelFilter, setLogLevelFilter] = useState<'all' | 'error'>('all');
  const [logQuery, setLogQuery] = useState('');
  const [copiedLogs, setCopiedLogs] = useState(false);
  const [openNodeIds, setOpenNodeIds] = useState<Record<string, boolean>>({});
  const [metricsHours, setMetricsHours] = useState<24 | 168 | 720>(24);
  const [metrics, setMetrics] = useState<FlowMetrics | null>(null);
  const [traceUrlTemplate, setTraceUrlTemplate] = useState<string | null>(null);
  const initialRunRequest = useRef<{ flowId: string; runId: string } | null>(null);

  useEffect(() => {
    if (initialRunRequest.current?.flowId !== flowId) {
      initialRunRequest.current = null;
    }
    const latestRun = runs[0];
    if (!flowId || loading || selectedRun || !latestRun) return;
    if (initialRunRequest.current?.runId === latestRun.id) return;

    initialRunRequest.current = { flowId, runId: latestRun.id };
    onSelectRun(latestRun.id);
  }, [flowId, loading, onSelectRun, runs, selectedRun]);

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

  const executionLogs = useMemo(() => {
    if (!selectedRun) return [];
    const entries: Array<{
      id: string;
      level: 'info' | 'pass' | 'error';
      source: string;
      message: string;
    }> = [];
    entries.push({
      id: 'run-start',
      level: 'info',
      source: 'runner',
      message: `Started flow "${selectedRun.flow_id}" (run ${selectedRun.run_id.slice(0, 8)}${
        selectedRun.trace_id ? `, trace ${selectedRun.trace_id.slice(0, 12)}` : ''
      })`,
    });
    for (const node of selectedRun.nodes) {
      const reqInfo = node.output?.request_url
        ? ` ${node.output.request_method ?? ''} ${node.output.request_url}`.trim()
        : '';
      const statusSuffix =
        node.output?.status_code != null
          ? ` -> HTTP ${node.output.status_code}`
          : node.output?.exit_code != null
          ? ` -> exit ${node.output.exit_code}`
          : '';
      entries.push({
        id: `${node.node_id}-exec`,
        level: node.status === 'PASSED' ? 'pass' : node.status === 'SKIPPED' ? 'info' : 'error',
        source: node.node_id,
        message: `[${node.node_type}] ${node.status} (${node.duration_ms} ms, attempts=${node.attempts})${
          reqInfo ? ` · ${reqInfo}` : ''
        }${statusSuffix}`,
      });
      if (node.error) {
        entries.push({
          id: `${node.node_id}-err`,
          level: 'error',
          source: node.node_id,
          message: `Error: ${node.error}`,
        });
      }
      for (const [k, v] of Object.entries(node.extracted ?? {})) {
        entries.push({
          id: `${node.node_id}-ext-${k}`,
          level: 'info',
          source: node.node_id,
          message: `Extracted ${k} = ${v}`,
        });
      }
      for (let i = 0; i < node.assertions.length; i++) {
        const a = node.assertions[i];
        entries.push({
          id: `${node.node_id}-assert-${i}`,
          level: a.passed ? 'pass' : 'error',
          source: node.node_id,
          message: `Assert [${a.assertion_type}] ${a.passed ? 'PASS' : 'FAIL'}: ${a.message}`,
        });
      }
      for (let i = 0; i < (node.output?.console_errors?.length ?? 0); i++) {
        entries.push({
          id: `${node.node_id}-console-${i}`,
          level: 'error',
          source: node.node_id,
          message: `Console error: ${node.output?.console_errors?.[i]}`,
        });
      }
      for (let i = 0; i < (node.output?.failed_requests?.length ?? 0); i++) {
        entries.push({
          id: `${node.node_id}-net-${i}`,
          level: 'error',
          source: node.node_id,
          message: `Failed request: ${node.output?.failed_requests?.[i]}`,
        });
      }
      if (node.output?.stderr) {
        entries.push({
          id: `${node.node_id}-stderr`,
          level: 'error',
          source: node.node_id,
          message: `Stderr: ${node.output.stderr}`,
        });
      }
    }
    entries.push({
      id: 'run-end',
      level: selectedRun.status === 'PASSED' ? 'pass' : 'error',
      source: 'runner',
      message: `Finished with status ${selectedRun.status} in ${selectedRun.duration_ms} ms`,
    });
    return entries;
  }, [selectedRun]);

  const filteredLogs = useMemo(() => {
    const q = logQuery.trim().toLowerCase();
    return executionLogs.filter((entry) => {
      if (logLevelFilter === 'error' && entry.level !== 'error') return false;
      if (q && !`${entry.source} ${entry.message}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [executionLogs, logLevelFilter, logQuery]);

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

  const isFailedRun =
    selectedRun?.status === 'FAILED' || selectedRun?.status === 'ERROR';

  useEffect(() => {
    setDiffData(null);
    if (detailView === 'diff' && !isFailedRun) {
      setDetailView('steps');
    }
  }, [selectedRun?.run_id, isFailedRun, detailView]);

  useEffect(() => {
    if (detailView !== 'diff' || !selectedRun || !isFailedRun) return;
    let active = true;
    setLoadingDiff(true);
    void api
      .getRunDiffLastPass(selectedRun.run_id)
      .then((res) => {
        if (active) setDiffData(res);
      })
      .catch(() => {
        if (active) setDiffData(null);
      })
      .finally(() => {
        if (active) setLoadingDiff(false);
      });
    return () => {
      active = false;
    };
  }, [detailView, selectedRun, isFailedRun]);

  return (
    <div className="vk-runs-view flex flex-1 flex-col overflow-hidden">
      {metrics && (
        <div
          className="vk-metrics-bar flex flex-wrap items-center justify-between gap-3 border-b px-4 py-1.5 text-[12px]"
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
      <div className="vk-run-workspace flex flex-1 overflow-hidden">
      {/* Left Run List */}
      <div
        className="vk-run-history flex w-72 shrink-0 flex-col border-r"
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

        <div className="vk-run-history-list flex-1 space-y-1 overflow-y-auto p-2">
          {filteredRuns.map((r) => {
            const active = selectedRun?.run_id === r.id;
            const pass = r.status === 'PASSED';
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => onSelectRun(r.id)}
                className={`vk-run-history-item flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left transition-colors${active ? ' is-selected' : ''}`}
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
      <div className="vk-run-detail flex-1 overflow-y-auto p-4">
        {!selectedRun ? (
          <div className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
            Select a run from the list to inspect step timing, assertions, and response payloads.
          </div>
        ) : (
          <div className="w-full space-y-3">
            {/* Run Summary Header */}
            <div
              className="vk-run-summary flex flex-wrap items-center justify-between gap-3 border p-3"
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

              <div className="flex items-center gap-2">
                <div
                  className="inline-flex border p-0.5 text-[12px]"
                  style={{
                    background: 'var(--surface-2)',
                    borderColor: 'var(--border)',
                    borderRadius: 'var(--radius-control)',
                  }}
                >
                  {(
                    [
                      { id: 'steps', label: 'Steps' },
                      { id: 'logs', label: `Logs (${executionLogs.length})` },
                      ...(isFailedRun
                        ? [{ id: 'diff' as const, label: 'Diff vs Last Pass' }]
                        : []),
                    ] as const
                  ).map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setDetailView(v.id)}
                      className="px-2.5 py-1 font-medium"
                      style={{
                        background: detailView === v.id ? 'var(--surface-1)' : 'transparent',
                        color: detailView === v.id ? 'var(--text)' : 'var(--text-muted)',
                        borderRadius: 'var(--radius-chip)',
                      }}
                    >
                      {v.label}
                    </button>
                  ))}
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
            </div>

            {/* Alert Progression Timeline */}
            <AlertTimeline status={selectedRun.status} timestampIso={selectedRun.finished_at} />

            {detailView === 'diff' ? (
              <div className="space-y-3">
                {loadingDiff ? (
                  <div className="p-4 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    Loading comparison against last passing run...
                  </div>
                ) : !diffData || !diffData.has_last_pass ? (
                  <div
                    className="border p-4 text-[12px]"
                    style={{
                      background: 'var(--surface-1)',
                      borderColor: 'var(--border)',
                      color: 'var(--text-muted)',
                      borderRadius: 'var(--radius-control)',
                    }}
                  >
                    No prior passing run found for this flow to compare against.
                  </div>
                ) : (
                  <>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Comparing failed run <code className="font-mono">{diffData.run_id.slice(0, 8)}</code>{' '}
                      against last pass <code className="font-mono">{diffData.last_pass_run_id?.slice(0, 8)}</code>
                    </div>
                    {diffData.nodes.map((nd) => (
                      <div
                        key={nd.node_id}
                        className="overflow-hidden border"
                        style={{
                          background: 'var(--surface-1)',
                          borderColor: 'var(--border)',
                          borderRadius: 'var(--radius-control)',
                        }}
                      >
                        <div
                          className="flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2"
                          style={{ borderColor: 'var(--border)', background: 'var(--surface-2)' }}
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[12px] font-semibold" style={{ color: 'var(--text)' }}>
                              {nd.node_id}
                            </span>
                            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              ({nd.node_type})
                            </span>
                          </div>
                          <div className="flex items-center gap-3 font-mono text-[11px]">
                            <span>
                              Status: {nd.passed_status_code ?? '—'} → {nd.failed_status_code ?? '—'}
                            </span>
                            {nd.latency_delta_ms != null && (
                              <span
                                style={{
                                  color: nd.latency_delta_ms > 0 ? 'var(--fail)' : 'var(--pass)',
                                }}
                              >
                                Latency: {nd.latency_delta_ms >= 0 ? `+${nd.latency_delta_ms}` : nd.latency_delta_ms} ms
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="grid grid-cols-1 divide-y md:grid-cols-2 md:divide-x md:divide-y-0" style={{ borderColor: 'var(--border)' }}>
                          <div className="space-y-2 p-3">
                            <div className="text-[11px] font-semibold" style={{ color: 'var(--pass)' }}>
                              Last Pass ({nd.passed_latency_ms ?? '—'} ms)
                            </div>
                            <pre className="max-h-32 overflow-auto font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              {Object.entries(nd.passed_headers).map(([k, v]) => `${k}: ${v}`).join('\n') || '(no headers)'}
                            </pre>
                            <pre className="max-h-48 overflow-auto border p-2 font-mono text-[11px]" style={{ borderColor: 'var(--border)', color: 'var(--text)', borderRadius: 'var(--radius-chip)' }}>
                              {nd.passed_body || '(empty body)'}
                            </pre>
                          </div>
                          <div className="space-y-2 p-3">
                            <div className="text-[11px] font-semibold" style={{ color: 'var(--fail)' }}>
                              Failed Run ({nd.failed_latency_ms} ms)
                            </div>
                            <pre className="max-h-32 overflow-auto font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              {Object.entries(nd.failed_headers).map(([k, v]) => `${k}: ${v}`).join('\n') || '(no headers)'}
                            </pre>
                            <pre className="max-h-48 overflow-auto border p-2 font-mono text-[11px]" style={{ borderColor: 'var(--border)', color: 'var(--text)', borderRadius: 'var(--radius-chip)' }}>
                              {nd.failed_body || '(empty body)'}
                            </pre>
                          </div>
                        </div>
                      </div>
                    ))}
                  </>
                )}
              </div>
            ) : detailView === 'logs' ? (
              <div
                className="overflow-hidden border"
                style={{
                  background: 'var(--surface-1)',
                  borderColor: 'var(--border)',
                  borderRadius: 'var(--radius-control)',
                }}
              >
                <div
                  className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2"
                  style={{ borderColor: 'var(--border)', background: 'var(--surface-2)' }}
                >
                  <div className="flex items-center gap-1 text-[12px]">
                    {(
                      [
                        { id: 'all', label: `All (${executionLogs.length})` },
                        {
                          id: 'error',
                          label: `Errors (${executionLogs.filter((l) => l.level === 'error').length})`,
                        },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setLogLevelFilter(opt.id)}
                        className="px-2 py-0.5 font-medium"
                        style={{
                          background: logLevelFilter === opt.id ? 'var(--surface-1)' : 'transparent',
                          color: logLevelFilter === opt.id ? 'var(--text)' : 'var(--text-muted)',
                          borderRadius: 'var(--radius-chip)',
                        }}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <div
                      className="flex items-center gap-1 border px-2 py-0.5"
                      style={{
                        background: 'var(--surface-1)',
                        borderColor: 'var(--border)',
                        borderRadius: 'var(--radius-chip)',
                      }}
                    >
                      <Search className="h-3 w-3" style={{ color: 'var(--text-faint)' }} />
                      <input
                        type="text"
                        value={logQuery}
                        onChange={(e) => setLogQuery(e.target.value)}
                        placeholder="Filter logs..."
                        aria-label="Filter execution logs"
                        className="w-36 bg-transparent text-[11px] focus:outline-none"
                        style={{ color: 'var(--text)' }}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const text = filteredLogs
                          .map((l) => `[${l.level.toUpperCase()}] [${l.source}] ${l.message}`)
                          .join('\n');
                        void navigator.clipboard?.writeText(text);
                        setCopiedLogs(true);
                        setTimeout(() => setCopiedLogs(false), 1500);
                      }}
                      className="inline-flex items-center gap-1 border px-2 py-0.5 text-[11px]"
                      style={{
                        background: 'var(--surface-1)',
                        borderColor: 'var(--border)',
                        color: 'var(--text-muted)',
                        borderRadius: 'var(--radius-chip)',
                      }}
                    >
                      <Copy className="h-3 w-3" />
                      {copiedLogs ? 'Copied' : 'Copy logs'}
                    </button>
                  </div>
                </div>
                <div className="max-h-[55vh] divide-y overflow-y-auto font-mono text-[12px]" style={{ borderColor: 'var(--border)' }}>
                  {filteredLogs.length === 0 ? (
                    <div className="p-4 text-center" style={{ color: 'var(--text-muted)' }}>
                      No matching log entries.
                    </div>
                  ) : (
                    filteredLogs.map((entry) => {
                      const badgeColor =
                        entry.level === 'pass'
                          ? 'var(--pass-strong)'
                          : entry.level === 'error'
                          ? 'var(--fail-strong)'
                          : 'var(--text-muted)';
                      const badgeBg =
                        entry.level === 'pass'
                          ? 'var(--pass-soft)'
                          : entry.level === 'error'
                          ? 'var(--fail-soft)'
                          : 'var(--surface-2)';
                      return (
                        <div
                          key={entry.id}
                          className="flex items-start gap-2.5 px-3 py-2"
                          style={{ borderColor: 'var(--border)' }}
                        >
                          <span
                            className="mt-0.5 shrink-0 px-1.5 py-0.5 text-[10px] font-semibold uppercase"
                            style={{ background: badgeBg, color: badgeColor, borderRadius: 4 }}
                          >
                            {entry.level}
                          </span>
                          <span className="w-28 shrink-0 truncate font-semibold" style={{ color: 'var(--text)' }}>
                            {entry.source}
                          </span>
                          <span className="min-w-0 flex-1 break-words" style={{ color: 'var(--text-muted)' }}>
                            {entry.message}
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            ) : (
            /* Per-Node Waterfall & Details */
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
            )}
          </div>
        )}
      </div>
      </div>
    </div>
  );
}
