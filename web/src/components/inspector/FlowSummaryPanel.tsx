import { Clock, Plus, Trash2 } from 'lucide-react';
import { formatDuration, formatRelativeTime, humanizeCron } from '../../lib/cronHuman';
import type { FlowSpec, StoredRunSummary } from '../../types';
import { StatusGlyph } from '../ui/VeriKnotGlyphs';

interface FlowSummaryPanelProps {
  spec: FlowSpec | null;
  lastRun: StoredRunSummary | null;
  flowVars: Record<string, string>;
  onUpdateCron: (cron: string) => void;
  onUpdateFlowVars: (vars: Record<string, string>) => void;
  onOpenRuns: () => void;
}

export function FlowSummaryPanel({
  spec,
  lastRun,
  flowVars,
  onUpdateCron,
  onUpdateFlowVars,
  onOpenRuns,
}: FlowSummaryPanelProps) {
  if (!spec) {
    return (
      <div className="p-4 text-[12px]" style={{ color: 'var(--text-muted)' }}>
        Fix the YAML syntax error to inspect this flow.
      </div>
    );
  }

  const varEntries = Object.entries(flowVars);

  const setVarEntry = (oldKey: string, newKey: string, newVal: string) => {
    const next: Record<string, string> = {};
    for (const [k, v] of varEntries) {
      if (k === oldKey) {
        if (newKey.trim()) next[newKey] = newVal;
      } else {
        next[k] = v;
      }
    }
    onUpdateFlowVars(next);
  };

  const addVar = () => {
    const key = `var_${varEntries.length + 1}`;
    onUpdateFlowVars({ ...flowVars, [key]: '' });
  };

  const removeVar = (key: string) => {
    const next = { ...flowVars };
    delete next[key];
    onUpdateFlowVars(next);
  };

  return (
    <div className="vk-flow-summary space-y-4 p-3 text-[13px]">
      {/* Flow Overview */}
      <div className="vk-flow-summary-heading space-y-1">
        <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text)' }}>
          Flow summary
        </h2>
        <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
          Select a step on the canvas to configure it, or edit flow-wide schedule and variables below.
        </p>
      </div>

      <div className="vk-flow-summary-metrics grid grid-cols-2 gap-2">
        <div
          className="border p-2.5"
          style={{
            background: 'var(--surface-1)',
            borderColor: 'var(--border)',
            borderRadius: 'var(--radius-control)',
          }}
        >
          <div className="text-[10px] font-semibold uppercase tracking-[0.08em]" style={{ color: 'var(--text-faint)' }}>
            Steps
          </div>
          <div className="mt-1 font-mono text-[18px] font-semibold tabular-nums" style={{ color: 'var(--text)' }}>
            {spec.nodes.length}
          </div>
        </div>
        <div
          className="border p-2.5"
          style={{
            background: 'var(--surface-1)',
            borderColor: 'var(--border)',
            borderRadius: 'var(--radius-control)',
          }}
        >
          <div className="text-[10px] font-semibold uppercase tracking-[0.08em]" style={{ color: 'var(--text-faint)' }}>
            Assertions
          </div>
          <div className="mt-1 font-mono text-[18px] font-semibold tabular-nums" style={{ color: 'var(--text)' }}>
            {spec.nodes.reduce((sum, node) => sum + (node.assertions?.length ?? 0), 0)}
          </div>
        </div>
      </div>

      {/* Last Run Card */}
      <div
        className="space-y-2 border p-2.5"
        style={{
          background: 'var(--surface-2)',
          borderColor: 'var(--border)',
          borderRadius: 'var(--radius-control)',
        }}
      >
        <div className="flex items-center justify-between">
          <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
            Last run
          </span>
          {lastRun && (
            <button
              type="button"
              onClick={onOpenRuns}
              className="text-[12px] font-medium hover:underline"
              style={{ color: 'var(--accent)' }}
            >
              View runs
            </button>
          )}
        </div>

        {lastRun ? (
          <div className="flex items-center justify-between">
            <span
              className="inline-flex items-center gap-1.5 text-[12px] font-semibold"
              style={{
                color: lastRun.status === 'PASSED' ? 'var(--pass-strong)' : 'var(--fail-strong)',
              }}
            >
              {lastRun.status === 'PASSED' ? (
                <StatusGlyph status="passed" className="h-4 w-4" />
              ) : (
                <StatusGlyph status="failed" className="h-4 w-4" />
              )}
              {lastRun.status === 'PASSED' ? 'Passed' : 'Failed'}
            </span>
            <span
              className="font-mono text-[12px] tabular-nums"
              style={{ color: 'var(--text-muted)' }}
              title={new Date(lastRun.started_at).toLocaleString()}
            >
              {formatDuration(lastRun.duration_ms)} &middot; {formatRelativeTime(lastRun.started_at)}
            </span>
          </div>
        ) : (
          <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
            No runs yet. Click <strong>Run flow</strong> to test now.
          </div>
        )}
      </div>

      {/* Schedule */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <label
            htmlFor="vk-flow-cron"
            className="text-[12px] font-semibold"
            style={{ color: 'var(--text-muted)' }}
          >
            Schedule
          </label>
          <span className="inline-flex items-center gap-1 text-[12px]" style={{ color: 'var(--text)' }}>
            <Clock className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
            {humanizeCron(spec.schedule?.cron)}
          </span>
        </div>
        <input
          id="vk-flow-cron"
          type="text"
          value={spec.schedule?.cron ?? ''}
          onChange={(e) => onUpdateCron(e.target.value)}
          placeholder="*/1 * * * *"
          className="w-full border px-2.5 font-mono text-[12px]"
          style={{
            height: 'var(--control-h)',
            background: 'var(--surface-2)',
            borderColor: 'var(--border)',
            color: 'var(--text)',
            borderRadius: 'var(--radius-control)',
          }}
        />
      </div>

      {/* Flow Variables (Arrange Vars) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
            Flow variables
          </span>
          <button
            type="button"
            onClick={addVar}
            className="inline-flex items-center gap-1 px-2 py-1 text-[12px] font-medium"
            style={{
              background: 'var(--surface-2)',
              color: 'var(--text)',
              borderRadius: 'var(--radius-chip)',
            }}
          >
            <Plus className="h-3.5 w-3.5" /> Add variable
          </button>
        </div>

        {varEntries.length === 0 ? (
          <div
            className="border px-3 py-2.5 text-[12px]"
            style={{
              borderColor: 'var(--border)',
              color: 'var(--text-muted)',
              borderRadius: 'var(--radius-control)',
            }}
          >
            No arrange variables defined. Add variables to reference via{' '}
            <code className="font-mono text-[11px]">{'{{vars.name}}'}</code>.
          </div>
        ) : (
          <div className="space-y-1.5">
            {varEntries.map(([k, v]) => (
              <div key={k} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={k}
                  onChange={(e) => setVarEntry(k, e.target.value, v)}
                  aria-label="Variable name"
                  className="w-2/5 border px-2 font-mono text-[12px]"
                  style={{
                    height: 'var(--control-h-sm)',
                    background: 'var(--surface-2)',
                    borderColor: 'var(--border)',
                    color: 'var(--text)',
                    borderRadius: 'var(--radius-control)',
                  }}
                />
                <input
                  type="text"
                  value={v}
                  onChange={(e) => setVarEntry(k, k, e.target.value)}
                  aria-label={`Value for ${k}`}
                  className="flex-1 border px-2 font-mono text-[12px]"
                  style={{
                    height: 'var(--control-h-sm)',
                    background: 'var(--surface-2)',
                    borderColor: 'var(--border)',
                    color: 'var(--text)',
                    borderRadius: 'var(--radius-control)',
                  }}
                />
                <button
                  type="button"
                  onClick={() => removeVar(k)}
                  aria-label={`Remove variable ${k}`}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Flow Metadata */}
      <div
        className="flex items-center justify-between border-t pt-3 text-[12px]"
        style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
      >
        <span>Steps</span>
        <span className="font-mono tabular-nums" style={{ color: 'var(--text)' }}>
          {spec.nodes.length}
        </span>
      </div>
    </div>
  );
}
