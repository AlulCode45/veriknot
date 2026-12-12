import { Clock, RotateCcw } from 'lucide-react';
import { formatRelativeTime } from '../../lib/cronHuman';
import type { RunStatus } from '../../types';
import { StatusGlyph } from '../ui/VeriKnotGlyphs';

interface AlertTimelineProps {
  status: RunStatus;
  timestampIso: string;
}

export function AlertTimeline({ status, timestampIso }: AlertTimelineProps) {
  const isFailure = status === 'FAILED' || status === 'ERROR';
  const isRecovery = status === 'PASSED';

  return (
    <div
      className="border px-3.5 py-2.5"
      style={{
        background: 'var(--surface-1)',
        borderColor: 'var(--border)',
        borderRadius: 'var(--radius-control)',
      }}
    >
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          Alert state progression
        </span>
        <span
          className="font-mono text-[11px] tabular-nums"
          style={{ color: 'var(--text-faint)' }}
          title={new Date(timestampIso).toLocaleString()}
        >
          {formatRelativeTime(timestampIso)}
        </span>
      </div>

      <div className="flex items-center gap-2 text-[12px]">
        <span
          className="inline-flex items-center gap-1.5 px-2 py-0.5 font-medium"
          style={{
            background: 'var(--pending-soft)',
            color: 'var(--pending-strong)',
            borderRadius: 'var(--radius-chip)',
          }}
        >
          <Clock className="h-3.5 w-3.5" />
          Pending
        </span>

        <span className="h-px flex-1" style={{ background: 'var(--border-strong)' }} />

        <span
          className="inline-flex items-center gap-1.5 px-2 py-0.5 font-medium"
          style={{
            background: isFailure ? 'var(--fail-soft)' : 'var(--surface-2)',
            color: isFailure ? 'var(--fail-strong)' : 'var(--text-faint)',
            borderRadius: 'var(--radius-chip)',
          }}
        >
          <StatusGlyph status="failed" className="h-3.5 w-3.5" />
          Failure
        </span>

        <span className="h-px flex-1" style={{ background: 'var(--border-strong)' }} />

        <span
          className="inline-flex items-center gap-1.5 px-2 py-0.5 font-medium"
          style={{
            background: isRecovery ? 'var(--recovery-soft)' : 'var(--surface-2)',
            color: isRecovery ? 'var(--recovery-strong)' : 'var(--text-faint)',
            borderRadius: 'var(--radius-chip)',
          }}
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Recovery
        </span>
      </div>
    </div>
  );
}
