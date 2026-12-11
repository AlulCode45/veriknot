import { useMemo } from 'react';

interface TemplateInputProps {
  value: string;
  onChange: (next: string) => void;
  flowVars: Record<string, string>;
  placeholder?: string;
  ariaLabel: string;
  invalid?: boolean;
  multiline?: boolean;
  rows?: number;
}

const TOKEN_RE = /(\{\{\s*[a-zA-Z0-9_.-]+\s*\}\})/g;

export function interpolatePreview(raw: string, vars: Record<string, string>): string | null {
  if (!raw.includes('{{')) return null;
  let replaced = false;
  const out = raw.replace(/\{\{\s*(?:vars\.)?([a-zA-Z0-9_-]+)\s*\}\}/g, (match, key) => {
    if (key in vars) {
      replaced = true;
      return vars[key];
    }
    return match;
  });
  return replaced ? out : null;
}

export function TemplateInput({
  value,
  onChange,
  flowVars,
  placeholder,
  ariaLabel,
  invalid = false,
  multiline = false,
  rows = 4,
}: TemplateInputProps) {
  const hasTokens = value.includes('{{');
  const preview = useMemo(() => interpolatePreview(value, flowVars), [value, flowVars]);
  const parts = useMemo(() => (hasTokens ? value.split(TOKEN_RE) : []), [hasTokens, value]);

  return (
    <div className="space-y-1.5">
      {multiline ? (
        <textarea
          aria-label={ariaLabel}
          rows={rows}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          spellCheck={false}
          className="vk-mono w-full resize-y border px-2.5 py-2 text-[12px] leading-relaxed"
          style={{
            background: 'var(--surface-2)',
            borderColor: invalid ? 'var(--fail)' : 'var(--border)',
            color: 'var(--text)',
            borderRadius: 'var(--radius-control)',
          }}
        />
      ) : (
        <input
          type="text"
          aria-label={ariaLabel}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          spellCheck={false}
          className="w-full border px-2.5 font-mono text-[12px]"
          style={{
            height: 'var(--control-h)',
            background: 'var(--surface-2)',
            borderColor: invalid ? 'var(--fail)' : 'var(--border)',
            color: 'var(--text)',
            borderRadius: 'var(--radius-control)',
          }}
        />
      )}

      {hasTokens && (
        <div
          className="flex flex-wrap items-center gap-0.5 break-all border px-2 py-1 font-mono text-[11px]"
          style={{
            background: 'var(--bg-canvas)',
            borderColor: 'var(--border)',
            borderRadius: 'var(--radius-chip)',
            color: 'var(--text-muted)',
          }}
        >
          {parts.map((part, idx) =>
            part.startsWith('{{') && part.endsWith('}}') ? (
              <span
                key={idx}
                className="px-1 py-0.5 font-medium"
                style={{
                  background: 'var(--accent-soft)',
                  color: 'var(--accent)',
                  borderRadius: 4,
                }}
              >
                {part}
              </span>
            ) : (
              <span key={idx}>{part}</span>
            )
          )}
        </div>
      )}

      {preview && (
        <div className="truncate font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
          Preview: <span style={{ color: 'var(--text)' }}>{preview}</span>
        </div>
      )}
    </div>
  );
}
