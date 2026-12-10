import { useMemo, useState } from 'react';
import { Check, Copy, Search } from 'lucide-react';
import type { NodeOutput } from '../../types';

interface ResponseViewerProps {
  output?: NodeOutput;
}

export function ResponseViewer({ output }: ResponseViewerProps) {
  const [tab, setTab] = useState<'body' | 'headers' | 'stderr' | 'raw'>('body');
  const [search, setSearch] = useState('');
  const [copied, setCopied] = useState(false);

  const formattedBody = useMemo(() => {
    if (!output?.body) return '';
    try {
      return JSON.stringify(JSON.parse(output.body), null, 2);
    } catch {
      return output.body;
    }
  }, [output?.body]);

  if (!output) {
    return (
      <div className="p-3 text-[12px]" style={{ color: 'var(--text-muted)' }}>
        No response payload captured for this step.
      </div>
    );
  }

  const headerEntries = Object.entries(output.headers ?? {});
  const hasStderr = Boolean(output.stderr && output.stderr.length > 0);
  const displayText =
    tab === 'body'
      ? formattedBody
      : tab === 'stderr'
      ? output.stderr ?? ''
      : tab === 'raw'
      ? output.body
      : headerEntries.map(([k, v]) => `${k}: ${v}`).join('\n');

  const filteredLines = search.trim()
    ? displayText
        .split('\n')
        .filter((line) => line.toLowerCase().includes(search.toLowerCase()))
        .join('\n')
    : displayText;

  const handleCopy = () => {
    void navigator.clipboard?.writeText(displayText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div
      className="overflow-hidden border"
      style={{
        background: 'var(--surface-1)',
        borderColor: 'var(--border)',
        borderRadius: 'var(--radius-control)',
      }}
    >
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-2.5 py-1.5"
        style={{ borderColor: 'var(--border)', background: 'var(--surface-2)' }}
      >
        <div className="flex items-center gap-1 text-[12px]">
          {(
            [
              { id: 'body', label: output.exit_code !== undefined ? 'Stdout' : 'Body' },
              ...(hasStderr ? [{ id: 'stderr' as const, label: 'Stderr' }] : []),
              ...(output.exit_code === undefined
                ? [{ id: 'headers' as const, label: `Headers (${headerEntries.length})` }]
                : []),
              { id: 'raw', label: 'Raw' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className="px-2 py-0.5 font-medium"
              style={{
                background: tab === t.id ? 'var(--surface-1)' : 'transparent',
                color: tab === t.id ? 'var(--text)' : 'var(--text-muted)',
                borderRadius: 'var(--radius-chip)',
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          {output.exit_code !== undefined && (
            <span
              className="px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums"
              style={{
                background: output.exit_code === 0 ? 'var(--pass-soft)' : 'var(--fail-soft)',
                color: output.exit_code === 0 ? 'var(--pass-strong)' : 'var(--fail-strong)',
                borderRadius: 'var(--radius-chip)',
              }}
            >
              exit {output.exit_code}
            </span>
          )}
          {output.truncated && (
            <span
              className="px-1.5 py-0.5 text-[11px] font-medium"
              style={{
                background: 'var(--pending-soft)',
                color: 'var(--pending-strong)',
                borderRadius: 'var(--radius-chip)',
              }}
            >
              Truncated at 256 KB
            </span>
          )}
          <div
            className="flex items-center gap-1 border px-1.5 py-0.5"
            style={{
              background: 'var(--surface-1)',
              borderColor: 'var(--border)',
              borderRadius: 'var(--radius-chip)',
            }}
          >
            <Search className="h-3 w-3" style={{ color: 'var(--text-faint)' }} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter..."
              aria-label="Filter response"
              className="w-24 bg-transparent text-[11px] focus:outline-none"
              style={{ color: 'var(--text)' }}
            />
          </div>
          <button
            type="button"
            onClick={handleCopy}
            aria-label="Copy response content"
            className="inline-flex items-center gap-1 border px-2 py-0.5 text-[11px]"
            style={{
              background: 'var(--surface-1)',
              borderColor: 'var(--border)',
              color: 'var(--text-muted)',
              borderRadius: 'var(--radius-chip)',
            }}
          >
            {copied ? <Check className="h-3 w-3" style={{ color: 'var(--pass)' }} /> : <Copy className="h-3 w-3" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      </div>

      <pre
        className="max-h-60 overflow-auto p-3 font-mono text-[12px] leading-relaxed"
        style={{ color: 'var(--text)' }}
      >
        {filteredLines || '(empty)'}
      </pre>
    </div>
  );
}
