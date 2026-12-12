import {
  CheckCircle2,
  LayoutGrid,
  Loader2,
  Lock,
  Map as MapIcon,
  Maximize,
  Play,
  Plus,
  Unlock,
  XCircle,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { formatDuration } from '../../lib/cronHuman';
import type { FlowRunResult } from '../../types';

interface CanvasControlsProps {
  locked: boolean;
  showMinimap: boolean;
  running: boolean;
  canRun: boolean;
  readOnly: boolean;
  lastRunBanner: FlowRunResult | null;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFitView: () => void;
  onTidyUp: () => void;
  onToggleLock: () => void;
  onToggleMinimap: () => void;
  onOpenPicker: () => void;
  onRunFlow: () => void;
  onViewRunResult: () => void;
}

export function CanvasControls({
  locked,
  showMinimap,
  running,
  canRun,
  readOnly,
  lastRunBanner,
  onZoomIn,
  onZoomOut,
  onFitView,
  onTidyUp,
  onToggleLock,
  onToggleMinimap,
  onOpenPicker,
  onRunFlow,
  onViewRunResult,
}: CanvasControlsProps) {
  const totalAssertions = lastRunBanner
    ? lastRunBanner.nodes.reduce((sum, n) => sum + n.assertions.length, 0)
    : 0;
  const passedAssertions = lastRunBanner
    ? lastRunBanner.nodes.reduce(
        (sum, n) => sum + n.assertions.filter((a) => a.passed).length,
        0
      )
    : 0;

  return (
    <>
      {/* Bottom-Left Compact Viewport Controls */}
      <div
        className="absolute bottom-4 left-4 flex items-center gap-1 border p-1"
        style={{
          zIndex: 'var(--z-controls)',
          background: 'var(--surface-1)',
          borderColor: 'var(--border)',
          borderRadius: 'var(--radius-control)',
          boxShadow: 'var(--shadow-node)',
        }}
      >
        <button
          type="button"
          onClick={onZoomIn}
          aria-label="Zoom in"
          title="Zoom in"
          className="inline-flex h-7 w-7 items-center justify-center"
          style={{ color: 'var(--text-muted)', borderRadius: 'var(--radius-chip)' }}
        >
          <ZoomIn className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onZoomOut}
          aria-label="Zoom out"
          title="Zoom out"
          className="inline-flex h-7 w-7 items-center justify-center"
          style={{ color: 'var(--text-muted)', borderRadius: 'var(--radius-chip)' }}
        >
          <ZoomOut className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onFitView}
          aria-label="Fit flow to screen"
          title="Fit to view"
          className="inline-flex h-7 w-7 items-center justify-center"
          style={{ color: 'var(--text-muted)', borderRadius: 'var(--radius-chip)' }}
        >
          <Maximize className="h-4 w-4" />
        </button>
        <div className="mx-0.5 h-4 w-px" style={{ background: 'var(--border)' }} />
        <button
          type="button"
          onClick={onTidyUp}
          disabled={readOnly}
          aria-label="Tidy up layout"
          title="Tidy up (auto-layout)"
          className="inline-flex h-7 items-center gap-1 px-2 text-[12px] font-medium disabled:opacity-40"
          style={{ color: 'var(--text)', borderRadius: 'var(--radius-chip)' }}
        >
          <LayoutGrid className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
          <span>Tidy up</span>
        </button>
        <button
          type="button"
          onClick={onToggleLock}
          aria-label={locked ? 'Unlock canvas' : 'Lock canvas'}
          title={locked ? 'Unlock canvas' : 'Lock canvas'}
          className="inline-flex h-7 w-7 items-center justify-center"
          style={{
            color: locked ? 'var(--accent)' : 'var(--text-muted)',
            background: locked ? 'var(--accent-soft)' : 'transparent',
            borderRadius: 'var(--radius-chip)',
          }}
        >
          {locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
        </button>
        <button
          type="button"
          onClick={onToggleMinimap}
          aria-label="Toggle minimap"
          title="Toggle minimap"
          className="inline-flex h-7 w-7 items-center justify-center"
          style={{
            color: showMinimap ? 'var(--accent)' : 'var(--text-muted)',
            background: showMinimap ? 'var(--accent-soft)' : 'transparent',
            borderRadius: 'var(--radius-chip)',
          }}
        >
          <MapIcon className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Bottom-Center Floating Primary Run Button + Post-Run Summary */}
      <div
        className="absolute bottom-4 left-1/2 flex -translate-x-1/2 flex-col items-center gap-2"
        style={{ zIndex: 'var(--z-controls)' }}
      >
        {lastRunBanner && !running && (
          <div
            className="flex items-center gap-2.5 border px-3 py-1.5 text-[12px]"
            style={{
              background: 'var(--surface-1)',
              borderColor:
                lastRunBanner.status === 'PASSED' ? 'var(--pass)' : 'var(--fail)',
              borderRadius: 'var(--radius-control)',
              boxShadow: 'var(--shadow-float)',
            }}
          >
            {lastRunBanner.status === 'PASSED' ? (
              <CheckCircle2 className="h-4 w-4" style={{ color: 'var(--pass)' }} />
            ) : (
              <XCircle className="h-4 w-4" style={{ color: 'var(--fail)' }} />
            )}
            <span className="font-medium" style={{ color: 'var(--text)' }}>
              {lastRunBanner.status === 'PASSED' ? 'Run passed' : 'Run failed'}
            </span>
            <span className="font-mono text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
              {formatDuration(lastRunBanner.duration_ms)}
              {totalAssertions > 0 ? ` · ${passedAssertions}/${totalAssertions} assertions` : ''}
            </span>
            <button
              type="button"
              onClick={onViewRunResult}
              className="ml-1 font-medium underline-offset-2 hover:underline"
              style={{ color: 'var(--accent)' }}
            >
              View result
            </button>
          </div>
        )}

        <div className="flex items-center gap-2">
          {!readOnly && (
            <button
              type="button"
              onClick={onOpenPicker}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap border px-3 text-[13px] font-medium transition-colors"
              style={{
                background: 'var(--surface-1)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text)',
                borderRadius: 'var(--radius-control)',
                boxShadow: 'var(--shadow-node)',
              }}
            >
              <Plus className="h-4 w-4" style={{ color: 'var(--accent)' }} />
              <span>Add step</span>
            </button>
          )}

          <button
            type="button"
            disabled={running || !canRun}
            onClick={onRunFlow}
            title="Run flow (Ctrl/Cmd+Enter)"
            className="inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap px-4 text-[13px] font-semibold transition-colors disabled:opacity-50"
            style={{
              background: 'var(--accent)',
              color: 'var(--accent-fg)',
              borderRadius: 'var(--radius-control)',
              boxShadow: 'var(--shadow-float)',
            }}
          >
            {running ? (
              <Loader2 className="vk-spin h-4 w-4" />
            ) : (
              <Play className="h-4 w-4 fill-current" />
            )}
            <span>{running ? 'Running...' : 'Run flow'}</span>
          </button>
        </div>
      </div>
    </>
  );
}
