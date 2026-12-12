import { useMemo, useRef, useState } from 'react';
import { Braces } from 'lucide-react';
import {
  useVariableSuggestions,
  type VariableSuggestion,
} from '../../lib/variableSuggestions';

interface TemplateInputProps {
  value: string;
  onChange: (next: string) => void;
  flowVars: Record<string, string>;
  placeholder?: string;
  ariaLabel: string;
  invalid?: boolean;
  multiline?: boolean;
  rows?: number;
  highlightInline?: boolean;
}

const TOKEN_RE = /(\{\{\s*[a-zA-Z0-9_.-]+\s*\}\})/g;
const TRIGGER_RE = /\{\{\s*([a-zA-Z0-9_.-]*)$/;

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
  highlightInline = false,
}: TemplateInputProps) {
  const ctxSuggestions = useVariableSuggestions();
  const [menuOpen, setMenuOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [replaceRange, setReplaceRange] = useState<[number, number] | null>(null);
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const highlightRef = useRef<HTMLDivElement | null>(null);

  const suggestions = useMemo<VariableSuggestion[]>(() => {
    const merged = [...ctxSuggestions];
    const seen = new Set(merged.map((s) => s.token));
    for (const [k, v] of Object.entries(flowVars)) {
      const token = `vars.${k}`;
      if (!seen.has(token)) {
        seen.add(token);
        merged.push({ token, label: token, category: 'Arrange', preview: v });
      }
    }
    return merged;
  }, [ctxSuggestions, flowVars]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return suggestions;
    return suggestions.filter(
      (s) =>
        s.token.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q) ||
        (s.preview && s.preview.toLowerCase().includes(q))
    );
  }, [query, suggestions]);

  const hasTokens = value.includes('{{');
  const inlineHighlight = highlightInline && !multiline;
  const preview = useMemo(() => interpolatePreview(value, flowVars), [value, flowVars]);
  const parts = useMemo(() => (hasTokens ? value.split(TOKEN_RE) : []), [hasTokens, value]);

  const detectTrigger = (nextValue: string, cursorPos: number | null) => {
    if (cursorPos == null || suggestions.length === 0) {
      setMenuOpen(false);
      return;
    }
    const before = nextValue.slice(0, cursorPos);
    const match = TRIGGER_RE.exec(before);
    if (match) {
      setQuery(match[1] ?? '');
      setReplaceRange([cursorPos - match[0].length, cursorPos]);
      setActiveIndex(0);
      setMenuOpen(true);
    } else {
      setMenuOpen(false);
    }
  };

  const applySuggestion = (item: VariableSuggestion) => {
    const insertion = `{{${item.token}}}`;
    const el = inputRef.current;
    const [start, end] = replaceRange ?? [
      el?.selectionStart ?? value.length,
      el?.selectionEnd ?? value.length,
    ];
    const next = value.slice(0, start) + insertion + value.slice(end);
    onChange(next);
    setMenuOpen(false);
    setReplaceRange(null);
    setQuery('');
    requestAnimationFrame(() => {
      if (inputRef.current) {
        const pos = start + insertion.length;
        inputRef.current.focus();
        inputRef.current.setSelectionRange(pos, pos);
      }
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (!menuOpen || filtered.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % filtered.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => (i - 1 + filtered.length) % filtered.length);
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      const chosen = filtered[Math.min(activeIndex, filtered.length - 1)];
      if (chosen) applySuggestion(chosen);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setMenuOpen(false);
    }
  };

  const toggleManualMenu = () => {
    if (menuOpen) {
      setMenuOpen(false);
      return;
    }
    const el = inputRef.current;
    const pos = el?.selectionStart ?? value.length;
    setReplaceRange([pos, el?.selectionEnd ?? pos]);
    setQuery('');
    setActiveIndex(0);
    setMenuOpen(true);
  };

  return (
    <div className="relative space-y-1.5">
      <div className="relative">
        {inlineHighlight && value && (
          <div
            ref={highlightRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 right-8 flex items-center overflow-hidden pl-2.5 font-mono text-[12px]"
            style={{ color: 'var(--text)' }}
          >
            <span className="whitespace-pre">
              {(hasTokens ? parts : [value]).map((part, idx) =>
                part.startsWith('{{') && part.endsWith('}}') ? (
                  <span
                    key={idx}
                    style={{
                      background: 'var(--accent-soft)',
                      color: 'var(--accent)',
                      borderRadius: 'var(--radius-chip)',
                    }}
                  >
                    {part}
                  </span>
                ) : (
                  <span key={idx}>{part}</span>
                )
              )}
            </span>
          </div>
        )}
        {multiline ? (
          <textarea
            ref={(node) => {
              inputRef.current = node;
            }}
            aria-label={ariaLabel}
            rows={rows}
            value={value}
            onChange={(e) => {
              onChange(e.target.value);
              detectTrigger(e.target.value, e.target.selectionStart);
            }}
            onKeyDown={handleKeyDown}
            onBlur={() => setTimeout(() => setMenuOpen(false), 120)}
            placeholder={placeholder}
            spellCheck={false}
            className="vk-mono w-full resize-y border py-2 pl-2.5 pr-8 text-[12px] leading-relaxed"
            style={{
              background: 'var(--surface-2)',
              borderColor: invalid ? 'var(--fail)' : 'var(--border)',
              color: 'var(--text)',
              borderRadius: 'var(--radius-control)',
            }}
          />
        ) : (
          <input
            ref={(node) => {
              inputRef.current = node;
            }}
            type="text"
            aria-label={ariaLabel}
            value={value}
            onChange={(e) => {
              onChange(e.target.value);
              detectTrigger(e.target.value, e.target.selectionStart);
            }}
            onScroll={(e) => {
              if (inlineHighlight && highlightRef.current) {
                highlightRef.current.scrollLeft = e.currentTarget.scrollLeft;
              }
            }}
            onKeyDown={handleKeyDown}
            onBlur={() => setTimeout(() => setMenuOpen(false), 120)}
            placeholder={placeholder}
            spellCheck={false}
            className={`w-full border pl-2.5 pr-8 font-mono text-[12px] ${
              inlineHighlight ? 'text-transparent' : ''
            }`}
            style={{
              height: 'var(--control-h)',
              background: 'var(--surface-2)',
              borderColor: invalid ? 'var(--fail)' : 'var(--border)',
              color: inlineHighlight ? 'transparent' : 'var(--text)',
              caretColor: 'var(--text)',
              borderRadius: 'var(--radius-control)',
            }}
          />
        )}

        {suggestions.length > 0 && (
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              toggleManualMenu();
            }}
            aria-label="Insert variable"
            title="Insert variable (or type {{ )"
            className="absolute right-1.5 top-1.5 inline-flex h-6 w-6 items-center justify-center border transition-colors hover:opacity-80"
            style={{
              background: menuOpen ? 'var(--accent-soft)' : 'var(--surface-1)',
              borderColor: menuOpen ? 'var(--accent)' : 'var(--border)',
              color: menuOpen ? 'var(--accent)' : 'var(--text-muted)',
              borderRadius: 'var(--radius-chip)',
            }}
          >
            <Braces className="h-3 w-3" />
          </button>
        )}

        {menuOpen && filtered.length > 0 && (
          <div
            role="listbox"
            aria-label="Variable suggestions"
            className="absolute left-0 right-0 mt-1 max-h-56 overflow-y-auto border p-1"
            style={{
              zIndex: 'var(--z-popover)',
              background: 'var(--surface-1)',
              borderColor: 'var(--border-strong)',
              borderRadius: 'var(--radius-control)',
              boxShadow: 'var(--shadow-float)',
            }}
          >
            {filtered.map((item, idx) => {
              const active = idx === activeIndex;
              return (
                <button
                  key={item.token}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    applySuggestion(item);
                  }}
                  onMouseEnter={() => setActiveIndex(idx)}
                  className="flex w-full items-center justify-between gap-2 px-2 py-1.5 text-left text-[12px]"
                  style={{
                    background: active ? 'var(--accent-soft)' : 'transparent',
                    borderRadius: 'var(--radius-chip)',
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <div
                      className="truncate font-mono text-[11px] font-semibold"
                      style={{ color: active ? 'var(--accent)' : 'var(--text)' }}
                    >
                      {`{{${item.label}}}`}
                    </div>
                    {item.preview && (
                      <div className="truncate font-mono text-[10px]" style={{ color: 'var(--text-faint)' }}>
                        {item.preview}
                      </div>
                    )}
                  </div>
                  <span
                    className="shrink-0 px-1.5 py-0.5 text-[10px] font-medium"
                    style={{
                      background: 'var(--surface-2)',
                      color: 'var(--text-muted)',
                      borderRadius: 'var(--radius-chip)',
                    }}
                  >
                    {item.category}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {hasTokens && !inlineHighlight && (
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
        <div
          className={`truncate font-mono ${inlineHighlight ? 'text-[10px]' : 'text-[11px]'}`}
          style={{ color: inlineHighlight ? 'var(--text-faint)' : 'var(--text-muted)' }}
        >
          Preview: <span style={{ color: inlineHighlight ? 'var(--text-muted)' : 'var(--text)' }}>{preview}</span>
        </div>
      )}
    </div>
  );
}
