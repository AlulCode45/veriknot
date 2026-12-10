import { useMemo } from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';

interface YamlEditorProps {
  value: string;
  onChange: (next: string) => void;
  valid: boolean;
  errorText?: string;
}

export function YamlEditor({ value, onChange, valid, errorText }: YamlEditorProps) {
  const lineCount = useMemo(() => Math.max(1, value.split('\n').length), [value]);

  return (
    <div className="flex h-full flex-col">
      {/* Sync status bar */}
      <div
        className="flex items-center justify-between border-b px-3 py-1.5 font-mono text-[11px]"
        style={{ borderColor: 'var(--vk-border)', background: 'var(--vk-bg-elevated)' }}
      >
        <div className="flex items-center gap-1.5">
          {valid ? (
            <>
              <CheckCircle2 className="h-3.5 w-3.5" style={{ color: 'var(--vk-pass)' }} />
              <span style={{ color: 'var(--vk-pass)' }}>SYNCED &bull; YAML &harr; Graph</span>
            </>
          ) : (
            <>
              <AlertCircle className="h-3.5 w-3.5" style={{ color: 'var(--vk-fail)' }} />
              <span style={{ color: 'var(--vk-fail)' }}>PARSE ERROR &bull; {errorText || 'Invalid YAML'}</span>
            </>
          )}
        </div>
        <span className="tabular-nums" style={{ color: 'var(--vk-text-muted)' }}>
          {lineCount} lines
        </span>
      </div>

      {/* Gutter + Mono Editor */}
      <div className="flex flex-1 overflow-hidden" style={{ background: 'var(--vk-bg-input)' }}>
        <div
          aria-hidden="true"
          className="w-11 shrink-0 select-none overflow-hidden border-r py-3 pr-2 text-right font-mono text-xs leading-6 tabular-nums"
          style={{
            borderColor: 'var(--vk-border)',
            background: 'var(--vk-bg-panel)',
            color: 'var(--vk-text-muted)',
          }}
        >
          {Array.from({ length: lineCount }, (_, i) => (
            <div key={i}>{i + 1}</div>
          ))}
        </div>
        <textarea
          aria-label="VeriKnot Flow YAML Editor"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          spellCheck={false}
          className="vk-mono flex-1 resize-none bg-transparent p-3 text-xs leading-6 focus:outline-none"
          style={{ color: 'var(--vk-text-primary)' }}
        />
      </div>
    </div>
  );
}
