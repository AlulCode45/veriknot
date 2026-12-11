import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Copy, Terminal, Trash2 } from 'lucide-react';
import type { FlowRunResult, NodeExecutionResult } from '../../types';

export interface ConsoleLogEntry {
  id: string;
  time: string;
  level: 'info' | 'pass' | 'error';
  source: string;
  nodeId?: string;
  message: string;
}

function nowTimeLabel(): string {
  const d = new Date();
  return d.toTimeString().slice(0, 8);
}

let logSeq = 0;
function nextLogId(): string {
  logSeq += 1;
  return `log-${Date.now()}-${logSeq}`;
}

export function makeConsoleEntry(
  level: ConsoleLogEntry['level'],
  source: string,
  message: string,
  nodeId?: string
): ConsoleLogEntry {
  return {
    id: nextLogId(),
    time: nowTimeLabel(),
    level,
    source,
    nodeId,
    message,
  };
}

export function buildLogEntriesFromNodeResult(res: NodeExecutionResult): ConsoleLogEntry[] {
  const entries: ConsoleLogEntry[] = [];
  const reqInfo = res.output?.request_url
    ? `${res.output.request_method ?? ''} ${res.output.request_url}`.trim()
    : '';
  const statusSuffix =
    res.output?.status_code != null
      ? ` -> HTTP ${res.output.status_code}`
      : res.output?.exit_code != null
      ? ` -> exit ${res.output.exit_code}`
      : '';
  const level: ConsoleLogEntry['level'] =
    res.status === 'PASSED' ? 'pass' : res.status === 'SKIPPED' ? 'info' : 'error';

  entries.push(
    makeConsoleEntry(
      level,
      res.node_id,
      `[${res.node_type}] ${res.status} (${res.duration_ms} ms)${reqInfo ? ` · ${reqInfo}` : ''}${statusSuffix}`,
      res.node_id
    )
  );

  if (res.error) {
    entries.push(makeConsoleEntry('error', res.node_id, `Error: ${res.error}`, res.node_id));
  }
  for (const [k, v] of Object.entries(res.extracted ?? {})) {
    entries.push(makeConsoleEntry('info', res.node_id, `Extracted ${k} = ${v}`, res.node_id));
  }
  for (const a of res.assertions) {
    entries.push(
      makeConsoleEntry(
        a.passed ? 'pass' : 'error',
        res.node_id,
        `Assert [${a.assertion_type}] ${a.passed ? 'PASS' : 'FAIL'}: ${a.message}`,
        res.node_id
      )
    );
  }
  for (const err of res.output?.console_errors ?? []) {
    entries.push(makeConsoleEntry('error', res.node_id, `Console error: ${err}`, res.node_id));
  }
  for (const req of res.output?.failed_requests ?? []) {
    entries.push(makeConsoleEntry('error', res.node_id, `Failed request: ${req}`, res.node_id));
  }
  if (res.output?.stderr) {
    entries.push(makeConsoleEntry('error', res.node_id, `Stderr: ${res.output.stderr}`, res.node_id));
  }
  return entries;
}

export function buildLogEntriesFromRun(run: FlowRunResult): ConsoleLogEntry[] {
  const entries: ConsoleLogEntry[] = [];
  for (const node of run.nodes) {
    entries.push(...buildLogEntriesFromNodeResult(node));
  }
  entries.push(
    makeConsoleEntry(
      run.status === 'PASSED' ? 'pass' : 'error',
      'runner',
      `Finished ${run.status} in ${run.duration_ms} ms${
        run.trace_id ? ` (trace ${run.trace_id.slice(0, 12)})` : ''
      }`
    )
  );
  return entries;
}

interface ExecutionConsoleProps {
  open: boolean;
  running: boolean;
  logs: ConsoleLogEntry[];
  canViewRun: boolean;
  onToggleOpen: () => void;
  onClear: () => void;
  onSelectNode: (nodeId: string) => void;
  onViewRuns: () => void;
}

export function ExecutionConsole({
  open,
  running,
  logs,
  canViewRun,
  onToggleOpen,
  onClear,
  onSelectNode,
  onViewRuns,
}: ExecutionConsoleProps) {
  const [filter, setFilter] = useState<'all' | 'error'>('all');
  const [copied, setCopied] = useState(false);
  const [height, setHeight] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('vk-console-height'));
      if (Number.isFinite(saved) && saved >= 110 && saved <= 520) return saved;
    } catch {
      // ignore storage errors
    }
    return 192;
  });
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const startResize = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = height;
    const onMove = (ev: MouseEvent) => {
      const next = Math.min(520, Math.max(110, startH + (startY - ev.clientY)));
      setHeight(next);
    };
    const onUp = (ev: MouseEvent) => {
      const next = Math.min(520, Math.max(110, startH + (startY - ev.clientY)));
      try {
        localStorage.setItem('vk-console-height', String(next));
      } catch {
        // ignore storage errors
      }
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const errorCount = useMemo(() => logs.filter((l) => l.level === 'error').length, [logs]);
  const visibleLogs = useMemo(
    () => (filter === 'error' ? logs.filter((l) => l.level === 'error') : logs),
    [filter, logs]
  );

  useEffect(() => {
    if (open && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [open, visibleLogs.length]);

  const handleCopy = () => {
    const text = visibleLogs
      .map((l) => `${l.time} [${l.level.toUpperCase()}] [${l.source}] ${l.message}`)
      .join('\n');
    void navigator.clipboard?.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div
      className="flex shrink-0 flex-col border-t"
      style={{
        background: 'var(--surface-1)',
        borderColor: 'var(--border)',
        zIndex: 'var(--z-panel)',
      }}
    >
      {open && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize console height"
          onMouseDown={startResize}
          className="h-1.5 cursor-row-resize border-b transition-colors hover:opacity-100"
          style={{
            background: 'var(--surface-2)',
            borderColor: 'var(--border)',
          }}
        />
      )}
      {/* Compact Header Bar */}
      <div
        className="flex h-9 items-center justify-between gap-2 px-3"
        style={{ background: 'var(--surface-2)' }}
      >
        <button
          type="button"
          onClick={onToggleOpen}
          className="flex items-center gap-2 text-[12px] font-semibold"
          style={{ color: 'var(--text)' }}
        >
          <Terminal className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
          <span>Console</span>
          <span
            className="px-1.5 py-0.5 font-mono text-[10px] tabular-nums"
            style={{
              background: 'var(--surface-1)',
              color: 'var(--text-muted)',
              borderRadius: 'var(--radius-chip)',
            }}
          >
            {logs.length}
          </span>
          {errorCount > 0 && (
            <span
              className="px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums"
              style={{
                background: 'var(--fail-soft)',
                color: 'var(--fail-strong)',
                borderRadius: 'var(--radius-chip)',
              }}
            >
              {errorCount} err
            </span>
          )}
          {running && (
            <span
              className="px-1.5 py-0.5 text-[10px] font-medium"
              style={{
                background: 'var(--accent-soft)',
                color: 'var(--accent)',
                borderRadius: 'var(--radius-chip)',
              }}
            >
              Running...
            </span>
          )}
        </button>

        <div className="flex items-center gap-1.5">
          {open && (
            <>
              <div
                className="inline-flex border p-0.5 text-[11px]"
                style={{
                  background: 'var(--surface-1)',
                  borderColor: 'var(--border)',
                  borderRadius: 'var(--radius-chip)',
                }}
              >
                {(['all', 'error'] as const).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setFilter(opt)}
                    className="px-2 py-0.5 font-medium"
                    style={{
                      background: filter === opt ? 'var(--surface-2)' : 'transparent',
                      color: filter === opt ? 'var(--text)' : 'var(--text-muted)',
                      borderRadius: 4,
                    }}
                  >
                    {opt === 'all' ? 'All' : 'Errors'}
                  </button>
                ))}
              </div>
              {canViewRun && (
                <button
                  type="button"
                  onClick={onViewRuns}
                  className="border px-2 py-0.5 text-[11px] font-medium hover:opacity-80"
                  style={{
                    background: 'var(--surface-1)',
                    borderColor: 'var(--border)',
                    color: 'var(--accent)',
                    borderRadius: 'var(--radius-chip)',
                  }}
                >
                  View in Runs
                </button>
              )}
              <button
                type="button"
                onClick={handleCopy}
                disabled={visibleLogs.length === 0}
                aria-label="Copy console logs"
                title="Copy logs"
                className="inline-flex items-center gap-1 border px-2 py-0.5 text-[11px] disabled:opacity-40"
                style={{
                  background: 'var(--surface-1)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-muted)',
                  borderRadius: 'var(--radius-chip)',
                }}
              >
                <Copy className="h-3 w-3" />
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
              <button
                type="button"
                onClick={onClear}
                disabled={logs.length === 0}
                aria-label="Clear console logs"
                title="Clear logs"
                className="inline-flex h-6 w-6 items-center justify-center border disabled:opacity-40"
                style={{
                  background: 'var(--surface-1)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-muted)',
                  borderRadius: 'var(--radius-chip)',
                }}
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onToggleOpen}
            aria-label={open ? 'Collapse console' : 'Expand console'}
            className="inline-flex h-6 w-6 items-center justify-center border"
            style={{
              background: 'var(--surface-1)',
              borderColor: 'var(--border)',
              color: 'var(--text-muted)',
              borderRadius: 'var(--radius-chip)',
            }}
          >
            {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Scrollable Log Body */}
      {open && (
        <div
          ref={scrollRef}
          className="overflow-y-auto border-t font-mono text-[11px]"
          style={{
            height,
            borderColor: 'var(--border)',
            background: 'var(--bg-canvas)',
          }}
        >
          {visibleLogs.length === 0 ? (
            <div className="p-3" style={{ color: 'var(--text-faint)' }}>
              {logs.length === 0
                ? 'Click "Run flow" or a step Play button to stream execution logs here.'
                : 'No error entries in current console.'}
            </div>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
              {visibleLogs.map((entry) => {
                const badgeBg =
                  entry.level === 'pass'
                    ? 'var(--pass-soft)'
                    : entry.level === 'error'
                    ? 'var(--fail-soft)'
                    : 'var(--surface-2)';
                const badgeFg =
                  entry.level === 'pass'
                    ? 'var(--pass-strong)'
                    : entry.level === 'error'
                    ? 'var(--fail-strong)'
                    : 'var(--text-muted)';
                return (
                  <div
                    key={entry.id}
                    className="flex items-start gap-2 px-3 py-1"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <span className="shrink-0 tabular-nums" style={{ color: 'var(--text-faint)' }}>
                      {entry.time}
                    </span>
                    <span
                      className="w-10 shrink-0 text-center text-[10px] font-semibold uppercase"
                      style={{ background: badgeBg, color: badgeFg, borderRadius: 3 }}
                    >
                      {entry.level === 'error' ? 'err' : entry.level}
                    </span>
                    {entry.nodeId ? (
                      <button
                        type="button"
                        onClick={() => onSelectNode(entry.nodeId!)}
                        className="w-28 shrink-0 truncate text-left font-semibold hover:underline"
                        style={{ color: 'var(--accent)' }}
                        title={`Select ${entry.nodeId}`}
                      >
                        {entry.source}
                      </button>
                    ) : (
                      <span className="w-28 shrink-0 truncate font-semibold" style={{ color: 'var(--text)' }}>
                        {entry.source}
                      </span>
                    )}
                    <span className="min-w-0 flex-1 break-words" style={{ color: 'var(--text)' }}>
                      {entry.message}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
