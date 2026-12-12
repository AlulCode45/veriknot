import { useMemo } from 'react';
import { X } from 'lucide-react';
import { StatusGlyph } from '../ui/VeriKnotGlyphs';

interface YamlModalProps {
  open: boolean;
  value: string;
  valid: boolean;
  errorText?: string;
  onChange: (next: string) => void;
  onClose: () => void;
}

export function YamlModal({
  open,
  value,
  valid,
  errorText,
  onChange,
  onClose,
}: YamlModalProps) {
  const lineCount = useMemo(() => Math.max(1, value.split('\n').length), [value]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 flex items-center justify-center p-6"
      style={{ zIndex: 'var(--z-modal)', background: 'var(--backdrop)' }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Edit flow as YAML"
    >
      <div
        className="flex h-[82vh] w-full max-w-4xl flex-col overflow-hidden border"
        style={{
          background: 'var(--surface-1)',
          borderColor: 'var(--border-strong)',
          borderRadius: 'var(--radius-panel)',
          boxShadow: 'var(--shadow-float)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between border-b px-4 py-3"
          style={{ borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-3">
            <span className="text-[14px] font-semibold" style={{ color: 'var(--text)' }}>
              Flow YAML (.veriknot.yaml)
            </span>
            {valid ? (
              <span
                className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium"
                style={{
                  background: 'var(--pass-soft)',
                  color: 'var(--pass-strong)',
                  borderRadius: 'var(--radius-chip)',
                }}
              >
                <StatusGlyph status="passed" className="h-3.5 w-3.5" /> Synced with graph
              </span>
            ) : (
              <span
                className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium"
                style={{
                  background: 'var(--fail-soft)',
                  color: 'var(--fail-strong)',
                  borderRadius: 'var(--radius-chip)',
                }}
              >
                <StatusGlyph status="failed" className="h-3.5 w-3.5" /> {errorText || 'Parse error'}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close YAML editor"
            className="inline-flex h-7 w-7 items-center justify-center"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-1 overflow-hidden" style={{ background: 'var(--bg-canvas)' }}>
          <div
            aria-hidden="true"
            className="w-12 shrink-0 select-none overflow-hidden border-r py-3 pr-2.5 text-right font-mono text-[12px] leading-6 tabular-nums"
            style={{
              borderColor: 'var(--border)',
              background: 'var(--surface-2)',
              color: 'var(--text-faint)',
            }}
          >
            {Array.from({ length: lineCount }, (_, i) => (
              <div key={i}>{i + 1}</div>
            ))}
          </div>
          <textarea
            aria-label="Flow YAML content"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            spellCheck={false}
            className="vk-mono flex-1 resize-none bg-transparent p-3 text-[12px] leading-6 focus:outline-none"
            style={{ color: 'var(--text)' }}
          />
        </div>
      </div>
    </div>
  );
}
