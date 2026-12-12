import { useMemo, useState } from 'react';
import {
  LayoutTemplate,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  Plus,
  Search,
  Sun,
} from 'lucide-react';
import { formatRelativeTime, humanizeCron } from '../../lib/cronHuman';
import type { RunStatus, StoredFlow, StoredRunSummary } from '../../types';
import { StatusGlyph } from '../ui/VeriKnotGlyphs';

interface FlowSidebarProps {
  flows: StoredFlow[];
  loading: boolean;
  selectedFlowId: string | null;
  lastRunByFlow: Record<
    string,
    Pick<StoredRunSummary, 'status' | 'duration_ms' | 'finished_at'>
  >;
  collapsed: boolean;
  theme: 'light' | 'dark';
  onToggleCollapse: () => void;
  onToggleTheme: () => void;
  onSelectFlow: (flow: StoredFlow) => void;
  onNewFlow: () => void;
  onOpenTemplates: () => void;
  onQuickRunFlow: (flowId: string) => void;
}

export function FlowSidebar({
  flows,
  loading,
  selectedFlowId,
  lastRunByFlow,
  collapsed,
  theme,
  onToggleCollapse,
  onToggleTheme,
  onSelectFlow,
  onNewFlow,
  onOpenTemplates,
  onQuickRunFlow,
}: FlowSidebarProps) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return flows;
    return flows.filter(
      (f) => f.name.toLowerCase().includes(q) || f.id.toLowerCase().includes(q)
    );
  }, [flows, query]);

  const renderStatusIcon = (status?: RunStatus) => {
    if (status === 'PASSED') {
      return <StatusGlyph status="passed" className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--pass)' }} />;
    }
    if (status === 'FAILED' || status === 'ERROR') {
      return <StatusGlyph status="failed" className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--fail)' }} />;
    }
    return <StatusGlyph status="unknown" className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-faint)' }} />;
  };

  if (collapsed) {
    return (
      <aside
        className="vk-flow-sidebar flex shrink-0 flex-col items-center justify-between border-r py-2.5"
        style={{
          width: 'var(--sidebar-rail-w)',
          background: 'var(--surface-1)',
          borderColor: 'var(--border)',
        }}
      >
        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label="Expand sidebar"
            title="Expand sidebar"
            className="inline-flex h-8 w-8 items-center justify-center border"
            style={{
              borderColor: 'var(--border)',
              background: 'var(--surface-2)',
              color: 'var(--text-muted)',
              borderRadius: 'var(--radius-control)',
            }}
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onNewFlow}
            aria-label="New flow"
            title="New flow"
            className="vk-ghost-button inline-flex h-8 w-8 items-center justify-center border border-transparent"
            style={{
              background: 'transparent',
              color: 'var(--text-muted)',
              borderRadius: 'var(--radius-control)',
            }}
          >
            <Plus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onOpenTemplates}
            aria-label="Browse templates"
            title="Templates"
            className="inline-flex h-8 w-8 items-center justify-center border"
            style={{
              borderColor: 'var(--border)',
              background: 'var(--surface-2)',
              color: 'var(--text-muted)',
              borderRadius: 'var(--radius-control)',
            }}
          >
            <LayoutTemplate className="h-4 w-4" />
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          className="inline-flex h-8 w-8 items-center justify-center border"
          style={{
            borderColor: 'var(--border)',
            background: 'var(--surface-2)',
            color: 'var(--text-muted)',
            borderRadius: 'var(--radius-control)',
          }}
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </aside>
    );
  }

  return (
    <aside
      className="vk-flow-sidebar flex shrink-0 flex-col border-r"
      style={{
        width: 'var(--sidebar-w)',
        background: 'var(--surface-1)',
        borderColor: 'var(--border)',
      }}
    >
      {/* Top Controls */}
      <div className="vk-sidebar-header space-y-2 border-b p-3" style={{ borderColor: 'var(--border)' }}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-[12px] font-semibold" style={{ color: 'var(--text)' }}>
              Flows
            </span>
            <span
              className="px-1.5 py-0.5 font-mono text-[10px] tabular-nums"
              style={{
                background: 'var(--surface-2)',
                color: 'var(--text-muted)',
                borderRadius: 'var(--radius-chip)',
              }}
            >
              {flows.length}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onNewFlow}
              aria-label="New flow"
              title="Create flow"
              className="vk-ghost-button inline-flex items-center gap-1 whitespace-nowrap border border-transparent px-2 py-1 text-[12px] font-medium transition-colors"
              style={{
                background: 'transparent',
                color: 'var(--text-muted)',
                borderRadius: 'var(--radius-control)',
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              New
            </button>
            <button
              type="button"
              onClick={onOpenTemplates}
              aria-label="Browse templates"
              title="Flow templates"
              className="inline-flex h-7 w-7 items-center justify-center border"
              style={{
                borderColor: 'var(--border)',
                background: 'var(--surface-2)',
                color: 'var(--text-muted)',
                borderRadius: 'var(--radius-control)',
              }}
            >
              <LayoutTemplate className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
              className="inline-flex h-7 w-7 items-center justify-center"
              style={{ color: 'var(--text-muted)', borderRadius: 'var(--radius-control)' }}
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div
          className="flex items-center gap-1.5 border px-2"
          style={{
            height: 'var(--control-h-sm)',
            background: 'var(--surface-2)',
            borderColor: 'var(--border)',
            borderRadius: 'var(--radius-control)',
          }}
        >
          <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-faint)' }} />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter flows..."
            aria-label="Filter flows"
            className="w-full bg-transparent text-[12px] focus:outline-none"
            style={{ color: 'var(--text)' }}
          />
        </div>
      </div>

      {/* Flow List */}
      <div className="vk-flow-list flex-1 space-y-1 overflow-y-auto p-2">
        {loading ? (
          <div className="space-y-2 p-1" aria-label="Loading flows">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-14 animate-pulse"
                style={{
                  background: 'var(--surface-2)',
                  borderRadius: 'var(--radius-control)',
                }}
              />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-2 py-6 text-center text-[12px]" style={{ color: 'var(--text-muted)' }}>
            No matching flows.
          </div>
        ) : (
          filtered.map((flow) => {
            const active = selectedFlowId === flow.id;
            const lastRun = lastRunByFlow[flow.id];
            const status = lastRun?.status;
            const statusLabel =
              status === 'PASSED'
                ? 'Passed'
                : status === 'FAILED'
                ? 'Failed'
                : status === 'ERROR'
                ? 'Error'
                : status === 'SKIPPED'
                ? 'Skipped'
                : 'No run result cached';
            const statusTooltip = lastRun
              ? `Last run: ${statusLabel} · ${lastRun.duration_ms}ms · ${formatRelativeTime(lastRun.finished_at)}`
              : statusLabel;
            return (
              <div
                key={flow.id}
                className={`vk-flow-entry group relative flex items-start gap-2 px-2.5 py-2 transition-colors${active ? ' is-selected' : ''}`}
                style={{
                  background: active ? 'var(--accent-soft)' : 'transparent',
                  borderLeft: active ? '2px solid var(--accent)' : '2px solid transparent',
                  borderRadius: '0 var(--radius-control) var(--radius-control) 0',
                }}
              >
                <button
                  type="button"
                  onClick={() => onSelectFlow(flow)}
                  aria-current={active ? 'page' : undefined}
                  className="vk-flow-entry-main flex min-w-0 flex-1 items-start gap-2 text-left"
                >
                  <span
                    className="mt-0.5"
                    role="img"
                    aria-label={statusTooltip}
                    title={statusTooltip}
                  >
                    {renderStatusIcon(status)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div
                      className="truncate text-[13px] font-medium"
                      style={{ color: 'var(--text)' }}
                    >
                      {flow.name}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11px]">
                      <span className="truncate" style={{ color: 'var(--text-muted)' }}>
                        {humanizeCron(flow.cron_expr)}
                      </span>
                      <span style={{ color: 'var(--border-strong)' }}>&middot;</span>
                      <span
                        style={{
                          color: flow.enabled ? 'var(--pass-strong)' : 'var(--text-faint)',
                        }}
                      >
                        {flow.enabled ? 'Active' : 'Paused'}
                      </span>
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onQuickRunFlow(flow.id);
                  }}
                  aria-label={`Run ${flow.name}`}
                  title="Run flow"
                  className="opacity-0 transition-opacity group-hover:opacity-100 inline-flex h-6 w-6 shrink-0 items-center justify-center border"
                  style={{
                    borderColor: 'var(--border)',
                    background: 'var(--surface-1)',
                    color: 'var(--accent)',
                    borderRadius: 'var(--radius-chip)',
                  }}
                >
                  <Play className="h-3 w-3" />
                </button>
              </div>
            );
          })
        )}
      </div>

      {/* Footer: Theme toggle + Version */}
      <div
        className="flex items-center justify-between border-t px-3 py-2 text-[12px]"
        style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
      >
        <span className="font-mono text-[11px] tabular-nums">v0.4.0</span>
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          className="inline-flex items-center gap-1.5 px-2 py-1 text-[12px] transition-colors"
          style={{
            background: 'var(--surface-2)',
            color: 'var(--text)',
            borderRadius: 'var(--radius-control)',
          }}
        >
          {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
        </button>
      </div>
    </aside>
  );
}
