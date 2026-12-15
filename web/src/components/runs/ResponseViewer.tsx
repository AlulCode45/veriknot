import { useMemo, useState } from 'react';
import { Check, Copy, Pin, Search } from 'lucide-react';
import type { NodeOutput } from '../../types';

interface ResponseViewerProps {
  output?: NodeOutput;
  nodeId?: string;
  pinned?: boolean;
  onTogglePin?: (output: NodeOutput) => void;
  onCopyJsonPath?: (expr: string) => void;
}

function JsonPathTree({
  value,
  path,
  nodeId,
  onPick,
}: {
  value: unknown;
  path: string;
  nodeId: string;
  onPick: (expr: string) => void;
}) {
  if (value === null || typeof value !== 'object') {
    const expr = path ? `{{steps.${nodeId}.body.${path}}}` : `{{steps.${nodeId}.body}}`;
    return (
      <button
        type="button"
        onClick={() => onPick(expr)}
        title={`Click to copy ${expr}`}
        className="rounded px-1 font-mono text-[11px] hover:underline"
        style={{ color: 'var(--accent)' }}
      >
        {JSON.stringify(value)}
      </button>
    );
  }
  const entries = Array.isArray(value)
    ? value.map((v, i) => [String(i), v] as const)
    : Object.entries(value as Record<string, unknown>);
  return (
    <div className="space-y-0.5 pl-3 border-l" style={{ borderColor: 'var(--border)' }}>
      {entries.map(([k, v]) => {
        const nextPath = path ? `${path}.${k}` : k;
        const expr = `{{steps.${nodeId}.body.${nextPath}}}`;
        return (
          <div key={nextPath} className="text-[11px] leading-5">
            <button
              type="button"
              onClick={() => onPick(expr)}
              title={`Copy ${expr}`}
              className="mr-1.5 font-mono font-semibold hover:underline"
              style={{ color: 'var(--text)' }}
            >
              {k}:
            </button>
            {v !== null && typeof v === 'object' ? (
              <JsonPathTree value={v} path={nextPath} nodeId={nodeId} onPick={onPick} />
            ) : (
              <JsonPathTree value={v} path={nextPath} nodeId={nodeId} onPick={onPick} />
            )}
          </div>
        );
      })}
    </div>
  );
}

export function ResponseViewer({
  output,
  nodeId,
  pinned,
  onTogglePin,
  onCopyJsonPath,
}: ResponseViewerProps) {
  const [tab, setTab] = useState<
    'body' | 'jsonpath' | 'headers' | 'request' | 'stderr' | 'screenshot' | 'diagnostics' | 'raw'
  >('body');
  const [search, setSearch] = useState('');
  const [copied, setCopied] = useState(false);

  const parsedJson = useMemo<unknown | null>(() => {
    if (!output?.body) return null;
    try {
      return JSON.parse(output.body);
    } catch {
      return null;
    }
  }, [output?.body]);

  const formattedBody = useMemo(() => {
    if (!output?.body) return '';
    return parsedJson !== null ? JSON.stringify(parsedJson, null, 2) : output.body;
  }, [output?.body, parsedJson]);

  if (!output) {
    return (
      <div className="p-3 text-[12px]" style={{ color: 'var(--text-muted)' }}>
        No response payload captured for this step.
      </div>
    );
  }

  const isCliOutput = output.exit_code != null;
  const headerEntries = Object.entries(output.headers ?? {});
  const reqHeaderEntries = Object.entries(output.request_headers ?? {});
  const hasRequest = Boolean(output.request_url) || reqHeaderEntries.length > 0;
  const hasStderr = Boolean(output.stderr && output.stderr.length > 0);
  const screenshotB64 =
    typeof output.extra?.screenshot_png_base64 === 'string' &&
    output.extra.screenshot_png_base64.length > 0
      ? output.extra.screenshot_png_base64
      : null;
  const consoleErrors = output.console_errors ?? [];
  const failedRequests = output.failed_requests ?? [];
  const diagCount = consoleErrors.length + failedRequests.length;
  const requestText = [
    output.request_url
      ? `${output.request_method ?? 'REQUEST'} ${output.request_url}`
      : output.request_method ?? '',
    ...reqHeaderEntries.map(([k, v]) => `${k}: ${v}`),
  ]
    .filter(Boolean)
    .join('\n');
  const displayText =
    tab === 'body'
      ? formattedBody
      : tab === 'stderr'
      ? output.stderr ?? ''
      : tab === 'request'
      ? requestText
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
              { id: 'body', label: isCliOutput ? 'Stdout' : 'Body' },
              ...(parsedJson !== null ? [{ id: 'jsonpath' as const, label: 'JSONPath Picker' }] : []),
              ...(hasStderr ? [{ id: 'stderr' as const, label: 'Stderr' }] : []),
              ...(!isCliOutput
                ? [{ id: 'headers' as const, label: `Headers (${headerEntries.length})` }]
                : []),
              ...(hasRequest ? [{ id: 'request' as const, label: 'Request' }] : []),
              ...(screenshotB64 ? [{ id: 'screenshot' as const, label: 'Screenshot' }] : []),
              ...(diagCount > 0 ? [{ id: 'diagnostics' as const, label: `Diagnostics (${diagCount})` }] : []),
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
          {onTogglePin && (
            <button
              type="button"
              onClick={() => onTogglePin(output)}
              aria-label={pinned ? 'Unpin node output' : 'Pin node output'}
              className="inline-flex items-center gap-1 border px-2 py-0.5 text-[11px] font-medium"
              style={{
                background: pinned ? 'var(--accent-soft)' : 'var(--surface-1)',
                borderColor: pinned ? 'var(--accent)' : 'var(--border)',
                color: pinned ? 'var(--accent)' : 'var(--text-muted)',
                borderRadius: 'var(--radius-chip)',
              }}
            >
              <Pin className="h-3 w-3" />
              <span>{pinned ? 'Pinned' : 'Pin'}</span>
            </button>
          )}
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

      {tab === 'jsonpath' && parsedJson !== null ? (
        <div className="max-h-60 space-y-2 overflow-auto p-3">
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            Click any JSON field to copy its interpolation expression{' '}
            <code className="font-mono">{`{{steps.${nodeId ?? 'step'}.body.<path>}}`}</code>:
          </div>
          <JsonPathTree
            value={parsedJson}
            path=""
            nodeId={nodeId ?? 'step'}
            onPick={(expr) => {
              void navigator.clipboard?.writeText(expr);
              onCopyJsonPath?.(expr);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          />
        </div>
      ) : tab === 'diagnostics' ? (
        <div className="space-y-3 p-3 text-[12px]">
          <div>
            <div className="mb-1 font-semibold" style={{ color: 'var(--text)' }}>
              Console Errors ({consoleErrors.length})
            </div>
            {consoleErrors.length === 0 ? (
              <p style={{ color: 'var(--text-muted)' }}>No console errors recorded.</p>
            ) : (
              <ul className="space-y-1 font-mono text-[11px]" style={{ color: 'var(--fail-strong)' }}>
                {consoleErrors.map((err, i) => (
                  <li key={i} className="rounded px-2 py-1" style={{ background: 'var(--fail-soft)' }}>
                    {err}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <div className="mb-1 font-semibold" style={{ color: 'var(--text)' }}>
              Failed Network Requests ({failedRequests.length})
            </div>
            {failedRequests.length === 0 ? (
              <p style={{ color: 'var(--text-muted)' }}>No failed network requests recorded.</p>
            ) : (
              <ul className="space-y-1 font-mono text-[11px]" style={{ color: 'var(--fail-strong)' }}>
                {failedRequests.map((req, i) => (
                  <li key={i} className="rounded px-2 py-1" style={{ background: 'var(--fail-soft)' }}>
                    {req}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : tab === 'screenshot' && screenshotB64 ? (
        <div className="space-y-2 p-3">
          <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--text-muted)' }}>
            <span>Captured PNG screenshot</span>
            <a
              href={`data:image/png;base64,${screenshotB64}`}
              download="veriknot-screenshot.png"
              className="font-medium hover:underline"
              style={{ color: 'var(--accent)' }}
            >
              Download PNG
            </a>
          </div>
          <img
            src={`data:image/png;base64,${screenshotB64}`}
            alt="Browser execution screenshot"
            className="max-h-80 w-auto border object-contain"
            style={{
              borderColor: 'var(--border)',
              borderRadius: 'var(--radius-chip)',
            }}
          />
        </div>
      ) : (
        <pre
          className="max-h-60 overflow-auto p-3 font-mono text-[12px] leading-relaxed"
          style={{ color: 'var(--text)' }}
        >
          {filteredLines || '(empty)'}
        </pre>
      )}
    </div>
  );
}
