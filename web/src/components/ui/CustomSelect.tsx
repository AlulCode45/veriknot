import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
  description?: string;
}

interface CustomSelectProps {
  value: string;
  options: SelectOption[];
  onChange: (val: string) => void;
  ariaLabel: string;
  compact?: boolean;
  mono?: boolean;
}

export function CustomSelect({
  value,
  options,
  onChange,
  ariaLabel,
  compact = false,
  mono = false,
}: CustomSelectProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const selected = options.find((o) => o.value === value) ?? options[0];

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`flex w-full items-center justify-between gap-2 border px-2.5 text-left text-[13px] transition-colors ${
          mono ? 'font-mono text-[12px]' : ''
        }`}
        style={{
          height: compact ? 'var(--control-h-sm)' : 'var(--control-h)',
          background: 'var(--surface-2)',
          borderColor: open ? 'var(--accent)' : 'var(--border)',
          color: 'var(--text)',
          borderRadius: 'var(--radius-control)',
        }}
      >
        <span className="truncate">{selected?.label ?? value}</span>
        <ChevronDown
          className="h-3.5 w-3.5 shrink-0"
          style={{ color: 'var(--text-muted)' }}
        />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 right-0 mt-1 max-h-60 overflow-y-auto border p-1"
          style={{
            zIndex: 'var(--z-popover)',
            background: 'var(--surface-1)',
            borderColor: 'var(--border-strong)',
            borderRadius: 'var(--radius-control)',
            boxShadow: 'var(--shadow-float)',
          }}
        >
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className="flex w-full items-center justify-between gap-2 px-2 py-1.5 text-left text-[12px] transition-colors"
                style={{
                  borderRadius: 'var(--radius-chip)',
                  background: isSelected ? 'var(--accent-soft)' : 'transparent',
                  color: isSelected ? 'var(--accent)' : 'var(--text)',
                }}
              >
                <div className="min-w-0">
                  <div className={mono ? 'font-mono font-medium' : 'font-medium'}>
                    {opt.label}
                  </div>
                  {opt.description && (
                    <div className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {opt.description}
                    </div>
                  )}
                </div>
                {isSelected && <Check className="h-3.5 w-3.5 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
