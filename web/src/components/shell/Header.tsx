import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Check,
  Clock,
  Code2,
  Copy,
  Download,
  FileUp,
  History,
  LogOut,
  MoreHorizontal,
  Save,
  Search,
  Settings,
  Workflow,
  Trash2,
} from 'lucide-react';
import { humanizeCron } from '../../lib/cronHuman';
import { useAuth } from '../auth/AuthGate';

export type MainTab = 'editor' | 'runs' | 'settings';
export type SaveState = 'saved' | 'unsaved' | 'saving';

interface HeaderProps {
  flowName: string;
  cronExpr?: string;
  activeTab: MainTab;
  scheduleActive: boolean;
  saveState: SaveState;
  canDelete: boolean;
  onRenameFlow: (nextName: string) => void;
  onTabChange: (tab: MainTab) => void;
  onToggleActive: () => void;
  onSave: () => void;
  onOpenPalette: () => void;
  onEditYaml: () => void;
  onOpenVersionHistory: () => void;
  onOpenImport: () => void;
  onExportYaml: () => void;
  onDuplicateFlow: () => void;
  onDeleteFlow: () => void;
}

export function Header({
  flowName,
  cronExpr,
  activeTab,
  scheduleActive,
  saveState,
  canDelete,
  onRenameFlow,
  onTabChange,
  onToggleActive,
  onSave,
  onOpenPalette,
  onEditYaml,
  onOpenVersionHistory,
  onOpenImport,
  onExportYaml,
  onDuplicateFlow,
  onDeleteFlow,
}: HeaderProps) {
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState(flowName);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const { authRequired, signOut } = useAuth();

  useEffect(() => {
    setNameDraft(flowName);
  }, [flowName]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [menuOpen]);

  const commitRename = () => {
    setRenaming(false);
    const trimmed = nameDraft.trim();
    if (trimmed && trimmed !== flowName) {
      onRenameFlow(trimmed);
    } else {
      setNameDraft(flowName);
    }
  };

  return (
    <header
      className="flex shrink-0 items-center justify-between gap-3 border-b px-4"
      style={{
        height: 'var(--header-h)',
        background: 'var(--surface-1)',
        borderColor: 'var(--border)',
        zIndex: 'var(--z-header)',
      }}
    >
      {/* Left: Brand mark + Breadcrumb + Cron chip */}
      <div className="flex min-w-0 items-center gap-2.5">
        <div className="flex items-center gap-2">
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
          <span className="text-[14px] font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
            VeriKnot
          </span>
        </div>

        <span style={{ color: 'var(--border-strong)' }}>/</span>

        <span className="hidden text-[13px] md:inline" style={{ color: 'var(--text-muted)' }}>
          Flows
        </span>
        <span className="hidden md:inline" style={{ color: 'var(--border-strong)' }}>
          /
        </span>

        {renaming ? (
          <input
            autoFocus
            type="text"
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitRename();
              if (e.key === 'Escape') {
                setNameDraft(flowName);
                setRenaming(false);
              }
            }}
            aria-label="Flow name"
            className="h-7 w-48 border px-2 text-[13px] font-semibold"
            style={{
              background: 'var(--surface-2)',
              borderColor: 'var(--accent)',
              borderRadius: 'var(--radius-control)',
              color: 'var(--text)',
            }}
          />
        ) : (
          <button
            type="button"
            onClick={() => setRenaming(true)}
            title="Click to rename flow"
            className="max-w-[200px] truncate px-1.5 py-0.5 text-[13px] font-semibold transition-colors hover:opacity-80"
            style={{ color: 'var(--text)', borderRadius: 'var(--radius-chip)' }}
          >
            {flowName}
          </button>
        )}

        <span
          title={cronExpr ? `Cron expression: ${cronExpr}` : 'No schedule configured'}
          className="hidden items-center gap-1 px-2 py-0.5 text-[12px] lg:inline-flex"
          style={{
            background: 'var(--surface-2)',
            color: 'var(--text-muted)',
            borderRadius: 'var(--radius-chip)',
          }}
        >
          <Clock className="h-3 w-3" />
          <span>{humanizeCron(cronExpr)}</span>
        </span>
      </div>

      {/* Center: Main Tabs */}
      <nav aria-label="Primary workspace views" className="flex h-full items-center gap-1">
        {(
          [
            { id: 'editor', label: 'Editor', icon: Workflow },
            { id: 'runs', label: 'Runs', icon: Activity },
            { id: 'settings', label: 'Settings', icon: Settings },
          ] as const
        ).map((t) => {
          const active = activeTab === t.id;
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onTabChange(t.id)}
              className="relative flex h-full items-center gap-1.5 px-3 text-[13px] font-medium transition-colors"
              style={{
                color: active ? 'var(--text)' : 'var(--text-muted)',
              }}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
              {active && (
                <span
                  className="absolute bottom-0 left-2 right-2 h-[2px]"
                  style={{ background: 'var(--accent)' }}
                />
              )}
            </button>
          );
        })}
      </nav>

      {/* Right: Schedule toggle, Save state, Save button, Overflow menu, Search */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onToggleActive}
          title={
            scheduleActive
              ? 'Schedule is active — flow runs automatically on cron'
              : 'Schedule is paused — click to enable automatic runs'
          }
          className="inline-flex items-center gap-1.5 border px-2.5 text-[12px] font-medium transition-colors"
          style={{
            height: 'var(--control-h-sm)',
            borderColor: scheduleActive ? 'var(--pass)' : 'var(--border)',
            background: scheduleActive ? 'var(--pass-soft)' : 'var(--surface-2)',
            color: scheduleActive ? 'var(--pass-strong)' : 'var(--text-muted)',
            borderRadius: 'var(--radius-control)',
          }}
        >
          <span
            className="h-2 w-2 rounded-full"
            style={{ background: scheduleActive ? 'var(--pass)' : 'var(--text-faint)' }}
          />
          <span>{scheduleActive ? 'Active' : 'Paused'}</span>
        </button>

        <span
          className="hidden text-[12px] xl:inline"
          style={{
            color:
              saveState === 'unsaved'
                ? 'var(--pending-strong)'
                : 'var(--text-faint)',
          }}
        >
          {saveState === 'saving'
            ? 'Saving...'
            : saveState === 'unsaved'
            ? 'Unsaved changes'
            : 'Saved'}
        </span>

        <button
          type="button"
          onClick={onSave}
          disabled={saveState === 'saving'}
          title="Save flow (Ctrl/Cmd+S)"
          className="inline-flex items-center gap-1.5 border px-3 text-[12px] font-medium transition-colors disabled:opacity-50"
          style={{
            height: 'var(--control-h-sm)',
            background: saveState === 'unsaved' ? 'var(--accent-soft)' : 'var(--surface-1)',
            borderColor: saveState === 'unsaved' ? 'var(--accent)' : 'var(--border)',
            color: saveState === 'unsaved' ? 'var(--accent)' : 'var(--text)',
            borderRadius: 'var(--radius-control)',
          }}
        >
          {saveState === 'saved' ? <Check className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
          <span>Save</span>
        </button>

        <div ref={menuRef} className="relative">
          <button
            type="button"
            aria-label="Flow actions"
            onClick={() => setMenuOpen((v) => !v)}
            className="inline-flex items-center justify-center border"
            style={{
              height: 'var(--control-h-sm)',
              width: 'var(--control-h-sm)',
              background: 'var(--surface-1)',
              borderColor: 'var(--border)',
              color: 'var(--text-muted)',
              borderRadius: 'var(--radius-control)',
            }}
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>

          {menuOpen && (
            <div
              className="absolute right-0 mt-1.5 w-48 border p-1"
              style={{
                zIndex: 'var(--z-popover)',
                background: 'var(--surface-1)',
                borderColor: 'var(--border-strong)',
                borderRadius: 'var(--radius-control)',
                boxShadow: 'var(--shadow-float)',
              }}
            >
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onEditYaml();
                }}
                className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] hover:opacity-80"
                style={{ color: 'var(--text)', borderRadius: 'var(--radius-chip)' }}
              >
                <Code2 className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
                Edit as YAML
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenVersionHistory();
                }}
                className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] hover:opacity-80"
                style={{ color: 'var(--text)', borderRadius: 'var(--radius-chip)' }}
              >
                <History className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
                Version history
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenImport();
                }}
                className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] hover:opacity-80"
                style={{ color: 'var(--text)', borderRadius: 'var(--radius-chip)' }}
              >
                <FileUp className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
                Import cURL / OpenAPI
              </button>
              <a
                href="/status"
                onClick={() => setMenuOpen(false)}
                className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] hover:opacity-80"
                style={{ color: 'var(--text)', borderRadius: 'var(--radius-chip)' }}
              >
                <Activity className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
                Public status page
              </a>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onExportYaml();
                }}
                className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] hover:opacity-80"
                style={{ color: 'var(--text)', borderRadius: 'var(--radius-chip)' }}
              >
                <Download className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
                Export YAML
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onDuplicateFlow();
                }}
                className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] hover:opacity-80"
                style={{ color: 'var(--text)', borderRadius: 'var(--radius-chip)' }}
              >
                <Copy className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
                Duplicate flow
              </button>
              {authRequired && (
                <>
                  <div className="my-1 border-t" style={{ borderColor: 'var(--border)' }} />
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      signOut();
                    }}
                    className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] hover:opacity-80"
                    style={{ color: 'var(--text)', borderRadius: 'var(--radius-chip)' }}
                  >
                    <LogOut className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
                    Sign out
                  </button>
                </>
              )}
              {canDelete && (
                <>
                  <div className="my-1 border-t" style={{ borderColor: 'var(--border)' }} />
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onDeleteFlow();
                    }}
                    className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] hover:opacity-80"
                    style={{ color: 'var(--fail-strong)', borderRadius: 'var(--radius-chip)' }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete flow
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenPalette}
          aria-label="Search commands and flows"
          className="hidden items-center gap-2 whitespace-nowrap border px-2.5 text-[12px] md:inline-flex"
          style={{
            height: 'var(--control-h-sm)',
            background: 'var(--surface-2)',
            borderColor: 'var(--border)',
            color: 'var(--text-muted)',
            borderRadius: 'var(--radius-control)',
          }}
        >
          <Search className="h-3.5 w-3.5" />
          <span>Search...</span>
          <kbd
            className="border px-1 font-mono text-[10px]"
            style={{
              background: 'var(--surface-1)',
              borderColor: 'var(--border)',
              color: 'var(--text-faint)',
              borderRadius: 'var(--radius-chip)',
            }}
          >
            Ctrl K
          </kbd>
        </button>
      </div>
    </header>
  );
}
