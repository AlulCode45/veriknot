import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check, ChevronDown, ChevronRight, LayoutTemplate, Minus, Moon, PanelLeftClose, PanelLeftOpen,
  Pause, Play, Plus, Search, Sun, X,
} from 'lucide-react';
import { formatRelativeTime, humanizeCron } from '../../lib/cronHuman';
import type { RunStatus, StoredFlow, StoredRunSummary } from '../../types';

/**
 * Sidebar flow: satu konsep dengan header (panel lembut, pil, status bulat).
 *  - Filter berbentuk segmented control dengan penanda yang bergeser.
 *  - Baris aktif mengembang dan menampilkan jadwalnya.
 *  - Bagian daftar bisa dilipat; flow gagal ada di "Needs attention".
 *  - "/" untuk cari, panah atas/bawah untuk pindah baris.
 */

type LastRun = Pick<StoredRunSummary, 'status' | 'duration_ms' | 'finished_at'>;
type FilterId = 'all' | 'failing' | 'paused';
type SortId = 'recent' | 'name' | 'status';

interface FlowSidebarProps {
  flows: StoredFlow[];
  loading: boolean;
  selectedFlowId: string | null;
  lastRunByFlow: Record<string, LastRun>;
  collapsed: boolean;
  theme: 'light' | 'dark';
  onToggleCollapse: () => void;
  onToggleTheme: () => void;
  onSelectFlow: (flow: StoredFlow) => void;
  onNewFlow: () => void;
  onOpenTemplates: () => void;
  onQuickRunFlow: (flowId: string) => void;
}

interface Row {
  flow: StoredFlow;
  lastRun?: LastRun;
  failing: boolean;
  paused: boolean;
  ts: number;
}

const FOCUS =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--accent)]';

const FILTERS: { id: FilterId; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'failing', label: 'Failing' },
  { id: 'paused', label: 'Paused' },
];

const STATUS_TEXT: Record<string, string> = {
  PASSED: 'Passed', FAILED: 'Failed', ERROR: 'Errored', SKIPPED: 'Skipped',
};

const statusText = (s?: RunStatus) => (s ? (STATUS_TEXT[s as string] ?? String(s)) : 'Not run yet');

const statusRank = (r: Row) =>
  r.failing ? 0 : !r.lastRun ? 1 : r.lastRun.status === 'SKIPPED' ? 2 : 3;

function describeRow(r: Row): string {
  const lines = [r.flow.name, humanizeCron(r.flow.cron_expr)];
  lines.push(
    r.lastRun
      ? `${statusText(r.lastRun.status)}, ${r.lastRun.duration_ms} ms, ${formatRelativeTime(r.lastRun.finished_at)}`
      : 'Not run yet',
  );
  if (r.paused) lines.push('Schedule paused');
  return lines.join('\n');
}

function initials(name: string): string {
  const words = name.split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return (words[0] ?? name).slice(0, 2).toUpperCase();
}

function StatusDot({ row }: { row: Row }) {
  const s = row.lastRun?.status;
  const Icon = row.failing ? X : s === 'PASSED' ? Check : s === 'SKIPPED' ? Minus : null;
  const bg = row.failing ? 'var(--fail)' : s === 'PASSED' ? 'var(--pass)' : 'var(--text-faint)';
  return (
    <span
      className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full"
      style={{
        background: Icon ? bg : 'var(--surface-1)',
        border: Icon ? 'none' : '1.5px solid var(--border-strong)',
        color: 'var(--port-icon)',
      }}
    >
      {Icon && <Icon aria-hidden="true" className="h-2.5 w-2.5" strokeWidth={4} />}
      <span className="sr-only">{statusText(s)}</span>
    </span>
  );
}

function IconButton({ label, onClick, children }: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[color:var(--text-muted)] transition-colors hover:bg-[var(--surface-2)] hover:text-[color:var(--text)] ${FOCUS}`}
    >
      {children}
    </button>
  );
}

const PANEL_STYLE = {
  background: 'var(--surface-1)',
  borderColor: 'var(--border)',
  boxShadow: '0 12px 32px -20px rgba(15, 23, 42, 0.35)',
};

export function FlowSidebar({
  flows, loading, selectedFlowId, lastRunByFlow, collapsed, theme,
  onToggleCollapse, onToggleTheme, onSelectFlow, onNewFlow, onOpenTemplates, onQuickRunFlow,
}: FlowSidebarProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterId>('all');
  const [sort, setSort] = useState<SortId>('recent');
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const rows: Row[] = useMemo(
    () =>
      flows.map((flow) => {
        const lastRun = lastRunByFlow[flow.id];
        const parsed = lastRun ? Date.parse(lastRun.finished_at) : NaN;
        return {
          flow,
          lastRun,
          failing: lastRun?.status === 'FAILED' || lastRun?.status === 'ERROR',
          paused: !flow.enabled,
          ts: Number.isNaN(parsed) ? -1 : parsed,
        };
      }),
    [flows, lastRunByFlow],
  );

  const counts = {
    all: rows.length,
    failing: rows.filter((r) => r.failing).length,
    paused: rows.filter((r) => r.paused).length,
  };

  const q = query.trim().toLowerCase();
  const visible = useMemo(() => {
    const byName = (a: Row, b: Row) =>
      a.flow.name.localeCompare(b.flow.name, undefined, { numeric: true, sensitivity: 'base' });
    return rows
      .filter((r) => {
        if (filter === 'failing' && !r.failing) return false;
        if (filter === 'paused' && !r.paused) return false;
        return !q || r.flow.name.toLowerCase().includes(q) || r.flow.id.toLowerCase().includes(q);
      })
      .sort((a, b) => {
        if (sort === 'name') return byName(a, b);
        if (sort === 'status') return statusRank(a) - statusRank(b) || byName(a, b);
        return b.ts - a.ts || byName(a, b);
      });
  }, [rows, filter, q, sort]);

  const grouped = filter === 'all' && !q && sort !== 'status';
  const attention = grouped ? visible.filter((r) => r.failing) : [];
  const rest = attention.length > 0 ? visible.filter((r) => !r.failing) : visible;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable)) return;
      if (!searchRef.current) return;
      e.preventDefault();
      searchRef.current.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const onListKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const items = Array.from(listRef.current?.querySelectorAll<HTMLElement>('[data-flow-row]') ?? []);
    if (items.length === 0) return;
    e.preventDefault();
    const i = items.indexOf(document.activeElement as HTMLElement);
    const next = e.key === 'ArrowDown' ? Math.min(i + 1, items.length - 1) : Math.max(i - 1, 0);
    items[i === -1 ? 0 : next].focus();
  };

  const themeLabel = `Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`;
  const ThemeIcon = theme === 'dark' ? Sun : Moon;

  /* ---------------- Mode ringkas ---------------- */
  if (collapsed) {
    return (
      <aside
        className="vk-flow-sidebar m-2 flex shrink-0 flex-col items-center gap-2 overflow-hidden rounded-2xl border py-3"
        style={{ ...PANEL_STYLE, width: 'var(--sidebar-rail-w)' }}
      >
        <IconButton label="Expand sidebar" onClick={onToggleCollapse}>
          <PanelLeftOpen className="h-4 w-4" />
        </IconButton>
        <IconButton label="New flow" onClick={onNewFlow}>
          <Plus className="h-4 w-4" />
        </IconButton>
        <IconButton label="Browse templates" onClick={onOpenTemplates}>
          <LayoutTemplate className="h-4 w-4" />
        </IconButton>

        <nav
          aria-label="Flows"
          className="flex min-h-0 w-full flex-1 flex-col items-center gap-2 overflow-y-auto py-2"
        >
          {[...attention, ...rest].map((r) => {
            const active = selectedFlowId === r.flow.id;
            return (
              <button
                key={r.flow.id}
                type="button"
                onClick={() => onSelectFlow(r.flow)}
                aria-current={active ? 'page' : undefined}
                aria-label={r.flow.name}
                title={describeRow(r)}
                className={`relative flex h-9 w-9 shrink-0 items-center justify-center text-[11px] font-semibold transition-all ${active ? 'rounded-xl' : 'rounded-full hover:rounded-xl'} ${FOCUS}`}
                style={{
                  background: active ? 'var(--accent)' : 'var(--surface-2)',
                  color: active ? '#fff' : 'var(--text-muted)',
                  opacity: r.paused ? 0.6 : 1,
                }}
              >
                {initials(r.flow.name)}
                <span className="absolute bottom-0 right-0 flex">
                  <StatusDot row={r} />
                </span>
              </button>
            );
          })}
        </nav>

        <IconButton label={themeLabel} onClick={onToggleTheme}>
          <ThemeIcon className="h-4 w-4" />
        </IconButton>
      </aside>
    );
  }

  /* ---------------- Mode penuh ---------------- */
  const renderRow = (r: Row) => {
    const active = selectedFlowId === r.flow.id;
    return (
      <li key={r.flow.id} className="group relative">
        <button
          type="button"
          data-flow-row
          onClick={() => onSelectFlow(r.flow)}
          aria-current={active ? 'page' : undefined}
          title={describeRow(r)}
          className={`flex w-full items-center gap-2.5 px-3 text-left transition-all ${active ? 'rounded-2xl py-2' : 'h-8 rounded-full hover:bg-[var(--surface-2)]'} ${FOCUS}`}
          style={{ background: active ? 'var(--accent-soft)' : undefined }}
        >
          <StatusDot row={r} />
          <span className="min-w-0 flex-1">
            <span
              className={`block truncate text-[13px] ${active ? 'font-semibold' : 'font-medium'}`}
              style={{ color: r.paused ? 'var(--text-muted)' : 'var(--text)' }}
            >
              {r.flow.name}
            </span>
            {active && (
              <span className="mt-0.5 block truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {humanizeCron(r.flow.cron_expr)}
              </span>
            )}
          </span>
          {r.paused && (
            <Pause aria-label="Schedule paused" className="h-3 w-3 shrink-0" style={{ color: 'var(--text-faint)' }} />
          )}
          {r.lastRun && (
            <span
              className="shrink-0 text-[11px] tabular-nums transition-opacity group-focus-within:opacity-0 group-hover:opacity-0"
              style={{ color: r.failing ? 'var(--fail-strong)' : 'var(--text-faint)' }}
            >
              {formatRelativeTime(r.lastRun.finished_at)}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => onQuickRunFlow(r.flow.id)}
          aria-label={`Run ${r.flow.name}`}
          title="Run flow"
          className={`absolute right-2 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full opacity-0 shadow-sm transition-all hover:scale-110 focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100 ${FOCUS}`}
          style={{ color: '#fff', background: 'var(--accent)' }}
        >
          <Play className="ml-0.5 h-3 w-3" fill="currentColor" />
        </button>
      </li>
    );
  };

  const section = (id: string, title: string, items: Row[], tone?: string) => {
    const open = !closed[id];
    return (
      <section aria-label={title} className="pt-2">
        <button
          type="button"
          onClick={() => setClosed((c) => ({ ...c, [id]: open }))}
          aria-expanded={open}
          className={`flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-[12px] font-medium ${FOCUS}`}
          style={{ color: tone ?? 'var(--text-muted)' }}
        >
          <ChevronRight className={`h-3 w-3 transition-transform ${open ? 'rotate-90' : ''}`} />
          {title}
          <span
            className="ml-auto rounded-full px-2 text-[11px] tabular-nums"
            style={{ background: tone ? 'var(--fail-soft)' : 'var(--surface-2)' }}
          >
            {items.length}
          </span>
        </button>
        {open && <ul className="space-y-0.5">{items.map(renderRow)}</ul>}
      </section>
    );
  };

  const emptyAction = `rounded-full border px-4 py-1.5 text-[12px] font-medium transition-colors hover:bg-[var(--surface-2)] ${FOCUS}`;

  return (
    <aside
      className="vk-flow-sidebar m-2 flex shrink-0 flex-col overflow-hidden rounded-2xl border"
      style={{ ...PANEL_STYLE, width: 'var(--sidebar-w)' }}
    >
      <div className="vk-sidebar-header space-y-2.5 px-3 pb-2">
        <div
          className="-mx-3 flex items-center gap-2 border-b pl-4 pr-3"
          style={{ height: 'var(--header-h)', borderColor: 'var(--border)' }}
        >
          <h2 className="text-[14px] font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
            Flows
          </h2>
          <span
            className="rounded-full px-2 text-[11px] leading-5 tabular-nums"
            style={{ background: 'var(--surface-2)', color: 'var(--text-muted)' }}
          >
            {loading ? '…' : counts.all}
          </span>
          <span className="flex-1" />
          <IconButton label="Collapse sidebar" onClick={onToggleCollapse}>
            <PanelLeftClose className="h-4 w-4" />
          </IconButton>
        </div>

        <button
          type="button"
          onClick={onNewFlow}
          className={`flex h-8 w-full items-center justify-center gap-1.5 rounded-full text-[12px] font-semibold transition-all hover:brightness-110 active:scale-[0.98] ${FOCUS}`}
          style={{ background: 'var(--accent)', color: 'var(--accent-fg)' }}
        >
          <Plus className="h-4 w-4" />
          New flow
        </button>

        <label
          className="flex h-8 items-center gap-2 rounded-full border border-transparent px-3 transition-colors focus-within:border-[var(--accent)]"
          style={{ background: 'var(--surface-2)' }}
        >
          <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-faint)' }} />
          <input
            ref={searchRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setQuery('');
                e.currentTarget.blur();
              }
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                listRef.current?.querySelector<HTMLElement>('[data-flow-row]')?.focus();
              }
            }}
            placeholder="Search flows"
            aria-label="Search flows"
            className="w-full min-w-0 bg-transparent text-[12px] placeholder:text-[color:var(--text-faint)] focus:outline-none"
            style={{ color: 'var(--text)' }}
          />
          {query ? (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                searchRef.current?.focus();
              }}
              aria-label="Clear search"
              className={`shrink-0 rounded-full ${FOCUS}`}
              style={{ color: 'var(--text-faint)' }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : (
            <kbd
              className="shrink-0 rounded-md px-1.5 text-[10px] leading-4 shadow-sm"
              style={{ background: 'var(--surface-1)', color: 'var(--text-faint)' }}
            >
              /
            </kbd>
          )}
        </label>

        <div
          role="group"
          aria-label="Filter flows"
          className="relative grid grid-cols-3 rounded-full p-1"
          style={{ background: 'var(--surface-2)' }}
        >
          <span
            aria-hidden="true"
            className="absolute bottom-1 left-1 top-1 rounded-full shadow-sm transition-transform duration-200 motion-reduce:transition-none"
            style={{
              width: 'calc((100% - 8px) / 3)',
              background: 'var(--surface-1)',
              transform: `translateX(${FILTERS.findIndex((f) => f.id === filter) * 100}%)`,
            }}
          />
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              aria-pressed={filter === f.id}
              className={`relative flex h-7 items-center justify-center gap-1.5 rounded-full text-[12px] font-medium ${FOCUS}`}
              style={{ color: filter === f.id ? 'var(--text)' : 'var(--text-muted)' }}
            >
              {f.label}
              <span
                className="text-[11px] tabular-nums"
                style={{
                  color: f.id === 'failing' && counts.failing > 0 ? 'var(--fail-strong)' : 'var(--text-faint)',
                }}
              >
                {counts[f.id]}
              </span>
            </button>
          ))}
        </div>

        <label className="flex items-center justify-end gap-1 text-[11px]" style={{ color: 'var(--text-faint)' }}>
          Sort by
          <span className="relative inline-flex items-center">
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as SortId)}
              className={`cursor-pointer appearance-none rounded-full py-0.5 pl-2 pr-6 text-[11px] font-medium hover:bg-[var(--surface-2)] ${FOCUS}`}
              style={{ color: 'var(--text-muted)', background: 'var(--surface-1)' }}
            >
              <option value="recent">Recently run</option>
              <option value="name">Name</option>
              <option value="status">Status</option>
            </select>
            <ChevronDown className="pointer-events-none absolute right-2 h-3 w-3" />
          </span>
        </label>
      </div>

      <div ref={listRef} onKeyDown={onListKeyDown} className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {loading ? (
          <ul aria-label="Loading flows" className="animate-pulse pt-2">
            {[72, 56, 64, 48].map((w) => (
              <li key={w} className="flex h-9 items-center gap-3 px-3">
                <span className="h-2 w-2 rounded-full" style={{ background: 'var(--surface-2)' }} />
                <span className="h-2.5 rounded-full" style={{ width: `${w}%`, background: 'var(--surface-2)' }} />
              </li>
            ))}
          </ul>
        ) : visible.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-3 py-10 text-center">
            <p className="text-[13px] font-semibold" style={{ color: 'var(--text)' }}>
              {flows.length === 0
                ? 'No flows yet'
                : q
                  ? `Nothing matches “${query.trim()}”`
                  : filter === 'failing' ? 'No failing flows' : 'No paused flows'}
            </p>
            {flows.length === 0 ? (
              <>
                <p className="text-[12px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  A flow chains steps together: set up data, send a request, check the result.
                </p>
                <button type="button" onClick={onOpenTemplates} className={emptyAction}
                  style={{ borderColor: 'var(--border)', color: 'var(--accent)' }}>
                  Start from a template
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setFilter('all');
                }}
                className={emptyAction}
                style={{ borderColor: 'var(--border)', color: 'var(--accent)' }}
              >
                Show all flows
              </button>
            )}
          </div>
        ) : (
          <>
            {attention.length > 0 && section('attention', 'Needs attention', attention, 'var(--fail-strong)')}
            {rest.length > 0 &&
              (attention.length > 0
                ? section('rest', 'Other flows', rest)
                : <ul className="space-y-0.5 pt-1">{rest.map(renderRow)}</ul>)}
          </>
        )}
      </div>

      <div className="flex items-center gap-1 border-t p-2" style={{ borderColor: 'var(--border)' }}>
        <button
          type="button"
          onClick={onOpenTemplates}
          className={`flex h-8 flex-1 items-center gap-2 rounded-full px-3 text-[12px] font-medium text-[color:var(--text-muted)] transition-colors hover:bg-[var(--surface-2)] hover:text-[color:var(--text)] ${FOCUS}`}
        >
          <LayoutTemplate className="h-4 w-4" />
          Templates
        </button>
        <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-faint)' }}>
          v0.4.0
        </span>
        <IconButton label={themeLabel} onClick={onToggleTheme}>
          <ThemeIcon className="h-4 w-4" />
        </IconButton>
      </div>
    </aside>
  );
}