import { useEffect, useRef, useState } from 'react';
import {
  Activity, Check, Code2, Copy, Download, FileUp, History, Loader2, LogOut, Minus,
  MoreHorizontal, Pencil, Play, Save, Search, Settings, Trash2, Workflow, X,
  type LucideIcon,
} from 'lucide-react';
import { formatRelativeTime, humanizeCron } from '../../lib/cronHuman';
import type { RunStatus } from '../../types';
import { useAuth } from '../auth/AuthGate';

/**
 * Header: panel mengambang berbentuk lembut, senada dengan sidebar.
 * Tab memakai segmented control dengan penanda yang bergeser.
 */

export type MainTab = 'editor' | 'runs' | 'settings';
export type SaveState = 'saved' | 'unsaved' | 'saving';

interface HeaderProps {
  flowName: string;
  cronExpr?: string;
  activeTab: MainTab;
  scheduleActive: boolean;
  saveState: SaveState;
  running: boolean;
  canRun: boolean;
  lastRun: { status: RunStatus; finishedAt: string } | null;
  canDelete: boolean;
  onRenameFlow: (nextName: string) => void;
  onTabChange: (tab: MainTab) => void;
  onToggleActive: () => void;
  onRun: () => void;
  onSave: () => void;
  onOpenPalette: () => void;
  onEditYaml: () => void;
  onOpenVersionHistory: () => void;
  onOpenImport: () => void;
  onExportYaml: () => void;
  onDuplicateFlow: () => void;
  onDeleteFlow: () => void;
}

const FOCUS =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--accent)]';

const GHOST = `inline-flex h-8 items-center justify-center rounded-full text-[color:var(--text-muted)] transition-colors hover:bg-[var(--surface-2)] hover:text-[color:var(--text)] ${FOCUS}`;

const TABS: { id: MainTab; label: string; icon: LucideIcon }[] = [
  { id: 'editor', label: 'Editor', icon: Workflow },
  { id: 'runs', label: 'Runs', icon: Activity },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const RUN_STATUS: Record<string, { label: string; color: string; bg: string; icon: LucideIcon }> = {
  PASSED: { label: 'Passed', color: 'var(--pass-strong)', bg: 'var(--pass)', icon: Check },
  SKIPPED: { label: 'Skipped', color: 'var(--text-muted)', bg: 'var(--text-faint)', icon: Minus },
  ERROR: { label: 'Errored', color: 'var(--fail-strong)', bg: 'var(--fail)', icon: X },
  FAILED: { label: 'Failed', color: 'var(--fail-strong)', bg: 'var(--fail)', icon: X },
};

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = isMac ? '⌘' : 'Ctrl';
const PLUS = isMac ? '' : '+';

/* Logo VeriKnot (tidak diubah dari versi asli) */
function BrandMark() {
  return (
    <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden="true">
      <rect x="0" y="0" width="32" height="32" rx="7" fill="var(--accent)" />
      <path
        d="M 8.5 16.5 L 23.5 16.5"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="2"
        strokeLinecap="round"
        opacity="0.55"
      />
      <path
        d="M 9 11 L 15 22 L 23.5 10.5"
        fill="none"
        stroke="var(--accent)"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M 9 11 L 15 22 L 23.5 10.5"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="9" cy="11" r="2.2" fill="#FFFFFF" />
      <circle cx="15" cy="22" r="2.2" fill="#FFFFFF" />
      <circle cx="23.5" cy="10.5" r="2.6" fill="var(--pass)" stroke="#FFFFFF" strokeWidth="1.3" />
    </svg>
  );
}

interface MenuEntry {
  label: string;
  icon: LucideIcon;
  onSelect?: () => void;
  href?: string;
  danger?: boolean;
}

function MenuItem({ entry, close }: { entry: MenuEntry; close: () => void }) {
  const Icon = entry.icon;
  const className = `flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[12px] font-medium transition-colors focus-visible:outline-none ${entry.danger
    ? 'text-[color:var(--fail-strong)] hover:bg-[var(--fail-soft)] focus-visible:bg-[var(--fail-soft)]'
    : 'text-[color:var(--text)] hover:bg-[var(--surface-2)] focus-visible:bg-[var(--surface-2)]'
    }`;
  const content = (
    <>
      <Icon
        className="h-3.5 w-3.5 shrink-0"
        style={{ color: entry.danger ? 'currentColor' : 'var(--text-muted)' }}
      />
      {entry.label}
    </>
  );
  if (entry.href) {
    return (
      <a role="menuitem" href={entry.href} onClick={close} className={className}>
        {content}
      </a>
    );
  }
  return (
    <button
      type="button"
      role="menuitem"
      onClick={() => {
        close();
        entry.onSelect?.();
      }}
      className={className}
    >
      {content}
    </button>
  );
}

export function Header({
  flowName, cronExpr, activeTab, scheduleActive, saveState, running, canRun, lastRun, canDelete,
  onRenameFlow, onTabChange, onToggleActive, onRun, onSave, onOpenPalette, onEditYaml,
  onOpenVersionHistory, onOpenImport, onExportYaml, onDuplicateFlow, onDeleteFlow,
}: HeaderProps) {
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState(flowName);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuPanelRef = useRef<HTMLDivElement>(null);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const { authRequired, signOut } = useAuth();

  useEffect(() => {
    setNameDraft(flowName);
  }, [flowName]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        menuTriggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    menuPanelRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const commitRename = () => {
    setRenaming(false);
    const trimmed = nameDraft.trim();
    if (trimmed && trimmed !== flowName) onRenameFlow(trimmed);
    else setNameDraft(flowName);
  };

  const onMenuKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = Array.from(
      menuPanelRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [],
    );
    if (items.length === 0) return;
    const i = items.indexOf(document.activeElement as HTMLElement);
    const next = e.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
    items[next].focus();
  };

  const menuGroups: MenuEntry[][] = [
    [
      { label: 'Edit as YAML', icon: Code2, onSelect: onEditYaml },
      { label: 'Import cURL / OpenAPI', icon: FileUp, onSelect: onOpenImport },
      { label: 'Version history', icon: History, onSelect: onOpenVersionHistory },
    ],
    [
      { label: 'Duplicate flow', icon: Copy, onSelect: onDuplicateFlow },
      { label: 'Export YAML', icon: Download, onSelect: onExportYaml },
      { label: 'Public status page', icon: Activity, href: '/status' },
    ],
    ...(authRequired ? [[{ label: 'Sign out', icon: LogOut, onSelect: signOut }]] : []),
    ...(canDelete
      ? [[{ label: 'Delete flow', icon: Trash2, onSelect: onDeleteFlow, danger: true }]]
      : []),
  ];

  const run = lastRun ? (RUN_STATUS[lastRun.status as string] ?? RUN_STATUS.FAILED) : null;
  const RunIcon = run?.icon;
  const lastRunAge = lastRun
    ? formatRelativeTime(lastRun.finishedAt).replace(/^(\d+)m ago$/, '$1 min ago')
    : '';
  const tabIndex = TABS.findIndex((t) => t.id === activeTab);
  const unsaved = saveState === 'unsaved';

  return (
    <header
      className="vk-workspace-header relative mx-2 mt-2 grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-3 rounded-2xl border px-3"
      style={{
        height: 'var(--header-h)',
        background: 'var(--surface-1)',
        borderColor: 'var(--border)',
        boxShadow: '0 12px 32px -20px rgba(15, 23, 42, 0.35)',
        zIndex: 'var(--z-header)' as unknown as number,
      }}
    >
      {/* Kiri: merek dan nama flow */}
      <div className="flex min-w-0 items-center gap-2 justify-self-start">
        <div className="flex shrink-0 items-center gap-2">
          <BrandMark />
          <span className="text-[14px] font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
            VeriKnot
          </span>
        </div>

        <span aria-hidden="true" className="shrink-0 px-0.5 text-[16px]" style={{ color: 'var(--border-strong)' }}>
          /
        </span>

        {renaming ? (
          <input
            autoFocus
            type="text"
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitRename();
              if (e.key === 'Escape') {
                setNameDraft(flowName);
                setRenaming(false);
              }
            }}
            aria-label="Flow name"
            className="h-8 w-40 rounded-full border px-3 text-[13px] font-semibold focus:outline-none xl:w-60"
            style={{ background: 'var(--surface-2)', borderColor: 'var(--accent)', color: 'var(--text)' }}
          />
        ) : (
          <button
            type="button"
            onClick={() => setRenaming(true)}
            title="Rename flow"
            className={`group flex h-8 min-w-0 cursor-text items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold transition-colors hover:bg-[var(--surface-2)] ${FOCUS}`}
            style={{ color: 'var(--text)' }}
          >
            <span className="max-w-[140px] truncate xl:max-w-[260px]">{flowName}</span>
            <Pencil
              className="h-3 w-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-100"
              style={{ color: 'var(--text-faint)' }}
            />
          </button>
        )}
      </div>

      {/* Tengah: segmented control */}
      <nav
        aria-label="Workspace views"
        className="vk-workspace-nav relative grid w-[300px] grid-cols-3 rounded-full p-1"
        style={{ background: 'var(--surface-2)' }}
      >
        <span
          aria-hidden="true"
          className="absolute bottom-1 left-1 top-1 rounded-full shadow-sm transition-transform duration-200 motion-reduce:transition-none"
          style={{
            width: 'calc((100% - 8px) / 3)',
            background: 'var(--surface-1)',
            transform: `translateX(${tabIndex * 100}%)`,
          }}
        />
        {TABS.map((t) => {
          const active = activeTab === t.id;
          const TabIcon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onTabChange(t.id)}
              aria-current={active ? 'page' : undefined}
              className={`relative flex h-7 items-center justify-center gap-1.5 rounded-full text-[12px] transition-colors ${active ? 'font-semibold' : 'font-medium'} ${FOCUS}`}
              style={{ color: active ? 'var(--text)' : 'var(--text-muted)' }}
            >
              <TabIcon className="h-3.5 w-3.5" style={active ? { color: 'var(--accent)' } : undefined} />
              {t.label}
            </button>
          );
        })}
      </nav>

      {/* Kanan: status dan jadwal, lalu aksi */}
      <div className="vk-header-actions flex min-w-0 items-center gap-1.5 justify-self-end">
        {lastRun && run && RunIcon && (
          <button
            type="button"
            onClick={() => onTabChange('runs')}
            title={`Open run history. Finished ${new Date(lastRun.finishedAt).toLocaleString()}`}
            aria-label={`Last run ${run.label.toLowerCase()} ${lastRunAge}. Open run history`}
            className={`hidden gap-2 pl-2 pr-3 text-[12px] lg:inline-flex ${GHOST}`}
          >
            <span
              aria-hidden="true"
              className="flex h-4 w-4 items-center justify-center rounded-full"
              style={{ background: run.bg, color: 'var(--port-icon)' }}
            >
              <RunIcon className="h-2.5 w-2.5" strokeWidth={4} />
            </span>
            <span className="font-medium" style={{ color: run.color }}>{run.label}</span>
            <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-faint)' }}>
              {lastRunAge}
            </span>
          </button>
        )}

        <button
          type="button"
          role="switch"
          aria-checked={scheduleActive}
          aria-label="Run on schedule"
          title={
            scheduleActive
              ? `Runs automatically${cronExpr ? ` (${cronExpr})` : ''}. Click to pause.`
              : 'Paused. Click to run automatically on schedule.'
          }
          onClick={onToggleActive}
          className={`inline-flex h-8 shrink-0 items-center gap-2 rounded-full border px-2 text-[12px] font-medium transition-colors hover:bg-[var(--surface-2)] ${FOCUS}`}
          style={{ borderColor: 'var(--border)', color: scheduleActive ? 'var(--text)' : 'var(--text-muted)' }}
        >
          <span
            aria-hidden="true"
            className="relative h-4 w-7 rounded-full transition-colors"
            style={{ background: scheduleActive ? 'var(--pass)' : 'var(--border-strong)' }}
          >
            <span
              className="absolute left-0.5 top-0.5 h-3 w-3 rounded-full bg-white shadow transition-transform motion-reduce:transition-none"
              style={{ transform: scheduleActive ? 'translateX(12px)' : 'none' }}
            />
          </span>
          <span className="hidden xl:inline">
            {scheduleActive ? humanizeCron(cronExpr) : 'Paused'}
          </span>
        </button>

        <button
          type="button"
          onClick={onSave}
          disabled={!unsaved}
          title={`Save flow (${MOD}${PLUS}S)`}
          aria-keyshortcuts="Meta+S Control+S"
          className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium transition-colors disabled:cursor-default ${unsaved ? 'hover:bg-[var(--surface-2)]' : ''} ${FOCUS}`}
          style={{
            borderColor: unsaved ? 'var(--border-strong)' : 'transparent',
            color: unsaved ? 'var(--text)' : 'var(--text-muted)',
          }}
        >
          {saveState === 'saving' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : unsaved ? (
            <Save className="h-3.5 w-3.5" />
          ) : (
            <Check className="h-3.5 w-3.5" />
          )}
          {saveState === 'saving' ? 'Saving' : unsaved ? 'Save' : 'Saved'}
          {unsaved && (
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full" style={{ background: 'var(--pending-strong)' }} />
          )}
        </button>

        {activeTab === 'editor' && (
          <button
            type="button"
            onClick={onRun}
            disabled={running || !canRun}
            title={`Run flow (${MOD}${PLUS}Enter)`}
            aria-keyshortcuts="Meta+Enter Control+Enter"
            className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-4 text-[12px] font-semibold transition-all hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS}`}
            style={{ background: 'var(--accent)', color: 'var(--accent-fg)' }}
          >
            {running ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Play className="h-3.5 w-3.5" fill="currentColor" />
            )}
            {running ? 'Running' : 'Run flow'}
          </button>
        )}

        <button
          type="button"
          onClick={onOpenPalette}
          aria-label="Search flows and commands"
          title={`Search flows and commands (${MOD}${PLUS}K)`}
          className={`min-w-8 gap-2 px-2 text-[12px] ${GHOST}`}
        >
          <Search className="h-4 w-4" />
          <kbd
            className="hidden rounded-md px-1.5 text-[10px] leading-4 2xl:inline"
            style={{ background: 'var(--surface-2)', color: 'var(--text-faint)' }}
          >
            {MOD}K
          </kbd>
        </button>

        <div ref={menuRef} className="relative">
          <button
            ref={menuTriggerRef}
            type="button"
            aria-label="Flow actions"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((v) => !v)}
            className={`w-8 ${GHOST}`}
            style={menuOpen ? { background: 'var(--surface-2)', color: 'var(--text)' } : undefined}
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>

          {menuOpen && (
            <div
              ref={menuPanelRef}
              role="menu"
              aria-label="Flow actions"
              onKeyDown={onMenuKeyDown}
              className="absolute right-0 mt-2 w-56 rounded-2xl border p-1.5"
              style={{
                zIndex: 'var(--z-popover)' as unknown as number,
                background: 'var(--surface-1)',
                borderColor: 'var(--border)',
                boxShadow: 'var(--shadow-float)',
              }}
            >
              {menuGroups.map((group, gi) => (
                <div
                  key={gi}
                  className={gi > 0 ? 'mt-1 border-t pt-1' : ''}
                  style={{ borderColor: 'var(--border)' }}
                >
                  {group.map((entry) => (
                    <MenuItem key={entry.label} entry={entry} close={() => setMenuOpen(false)} />
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}