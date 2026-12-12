import { X } from 'lucide-react';
import { StatusGlyph } from './VeriKnotGlyphs';

export interface ToastItem {
  id: string;
  tone: 'success' | 'error' | 'info';
  message: string;
}

interface ToastStackProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed right-4 top-16 flex w-80 flex-col gap-2"
      style={{ zIndex: 'var(--z-toast)' }}
      aria-live="polite"
    >
      {toasts.map((t) => {
        const status =
          t.tone === 'success' ? 'passed' : t.tone === 'error' ? 'failed' : 'info';
        const color =
          t.tone === 'success'
            ? 'var(--pass-strong)'
            : t.tone === 'error'
            ? 'var(--fail-strong)'
            : 'var(--accent)';
        const border =
          t.tone === 'success'
            ? 'var(--pass)'
            : t.tone === 'error'
            ? 'var(--fail)'
            : 'var(--border-strong)';

        return (
          <div
            key={t.id}
            className="flex items-start gap-2.5 border px-3 py-2.5 text-[12px]"
            style={{
              background: 'var(--surface-1)',
              borderColor: border,
              borderRadius: 'var(--radius-control)',
              boxShadow: 'var(--shadow-float)',
              color: 'var(--text)',
            }}
          >
            <StatusGlyph status={status} className="mt-0.5 h-4 w-4 shrink-0" style={{ color }} />
            <span className="flex-1 leading-snug">{t.message}</span>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label="Dismiss notification"
              className="p-0.5 hover:opacity-80"
              style={{ color: 'var(--text-faint)' }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
