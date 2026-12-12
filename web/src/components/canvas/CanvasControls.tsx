import {
  LayoutGrid,
  Lock,
  Map as MapIcon,
  Maximize,
  Plus,
  Unlock,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

interface CanvasControlsProps {
  locked: boolean;
  showMinimap: boolean;
  readOnly: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFitView: () => void;
  onTidyUp: () => void;
  onToggleLock: () => void;
  onToggleMinimap: () => void;
  onOpenPicker: () => void;
}

export function CanvasControls({
  locked,
  showMinimap,
  readOnly,
  onZoomIn,
  onZoomOut,
  onFitView,
  onTidyUp,
  onToggleLock,
  onToggleMinimap,
  onOpenPicker,
}: CanvasControlsProps) {
  return (
    <div
      className="vk-canvas-controls absolute bottom-4 left-4 flex items-center gap-1 border p-1"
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
      {!readOnly && (
        <>
          <div className="mx-0.5 h-4 w-px" style={{ background: 'var(--border)' }} />
          <button
            type="button"
            onClick={onOpenPicker}
            className="vk-ghost-button inline-flex h-8 shrink-0 items-center gap-1.5 border border-transparent px-2.5 text-[12px] font-medium transition-colors"
            style={{
              background: 'transparent',
              color: 'var(--text-muted)',
              borderRadius: 'var(--radius-control)',
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add step</span>
          </button>
        </>
      )}
    </div>
  );
}
