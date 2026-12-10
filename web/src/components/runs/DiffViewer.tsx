import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import type { AssertionOutcome } from '../../types';

interface DiffViewerProps {
  outcome: AssertionOutcome;
}

function splitCharDiff(expected: string, actual: string) {
  let prefixLen = 0;
  const minLen = Math.min(expected.length, actual.length);
  while (prefixLen < minLen && expected[prefixLen] === actual[prefixLen]) {
    prefixLen++;
  }
  let suffixLen = 0;
  while (
    suffixLen < minLen - prefixLen &&
    expected[expected.length - 1 - suffixLen] === actual[actual.length - 1 - suffixLen]
  ) {
    suffixLen++;
  }
  return {
    prefix: expected.slice(0, prefixLen),
    expMid: expected.slice(prefixLen, expected.length - suffixLen),
    actMid: actual.slice(prefixLen, actual.length - suffixLen),
    suffix: suffixLen > 0 ? expected.slice(expected.length - suffixLen) : '',
  };
}

export function DiffViewer({ outcome }: DiffViewerProps) {
  const [mode, setMode] = useState<'unified' | 'split'>('unified');
  const [copied, setCopied] = useState(false);

  const { prefix, expMid, actMid, suffix } = splitCharDiff(outcome.expected, outcome.actual);

  const copyDiff = () => {
    void navigator.clipboard?.writeText(
      `- Expected: ${outcome.expected}\n+ Actual:   ${outcome.actual}`
    );
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div
      className="overflow-hidden border font-mono text-[12px]"
      style={{
        borderColor: 'var(--border)',
        background: 'var(--surface-1)',
        borderRadius: 'var(--radius-control)',
      }}
    >
      <div
        className="flex items-center justify-between border-b px-2.5 py-1 font-sans text-[11px]"
        style={{ borderColor: 'var(--border)', background: 'var(--surface-2)' }}
      >
        <span className="font-medium" style={{ color: 'var(--text-muted)' }}>
          Expected vs Actual
        </span>
        <div className="flex items-center gap-1.5">
          <div
            className="inline-flex border p-0.5"
            style={{
              background: 'var(--surface-1)',
              borderColor: 'var(--border)',
              borderRadius: 'var(--radius-chip)',
            }}
          >
            {(['unified', 'split'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className="px-1.5 py-0.5 text-[11px] font-medium"
                style={{
                  background: mode === m ? 'var(--accent-soft)' : 'transparent',
                  color: mode === m ? 'var(--accent)' : 'var(--text-muted)',
                  borderRadius: 4,
                }}
              >
                {m === 'unified' ? 'Unified' : 'Split'}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={copyDiff}
            aria-label="Copy diff"
            className="inline-flex items-center gap-1 border px-1.5 py-0.5 text-[11px]"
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

      {mode === 'unified' ? (
        <div>
          <div className="flex" style={{ background: 'var(--diff-del-bg)' }}>
            <span
              className="w-8 shrink-0 select-none border-r px-1.5 py-1 text-right tabular-nums"
              style={{ borderColor: 'var(--border)', color: 'var(--text-faint)' }}
            >
              1
            </span>
            <span
              className="w-5 shrink-0 select-none py-1 text-center font-semibold"
              style={{ color: 'var(--fail-strong)' }}
            >
              -
            </span>
            <div className="min-w-0 flex-1 break-all py-1 pr-2">
              {prefix}
              {expMid && (
                <mark
                  className="px-0.5 text-inherit"
                  style={{ background: 'var(--diff-del-char)', borderRadius: 3 }}
                >
                  {expMid}
                </mark>
              )}
              {suffix}
            </div>
          </div>
          <div className="flex" style={{ background: 'var(--diff-add-bg)' }}>
            <span
              className="w-8 shrink-0 select-none border-r px-1.5 py-1 text-right tabular-nums"
              style={{ borderColor: 'var(--border)', color: 'var(--text-faint)' }}
            >
              1
            </span>
            <span
              className="w-5 shrink-0 select-none py-1 text-center font-semibold"
              style={{ color: 'var(--pass-strong)' }}
            >
              +
            </span>
            <div className="min-w-0 flex-1 break-all py-1 pr-2">
              {prefix}
              {actMid && (
                <mark
                  className="px-0.5 text-inherit"
                  style={{ background: 'var(--diff-add-char)', borderRadius: 3 }}
                >
                  {actMid}
                </mark>
              )}
              {suffix}
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 divide-x" style={{ borderColor: 'var(--border)' }}>
          <div className="p-2 break-all" style={{ background: 'var(--diff-del-bg)' }}>
            <div className="mb-1 font-sans text-[10px] font-semibold" style={{ color: 'var(--fail-strong)' }}>
              Expected
            </div>
            {prefix}
            {expMid && (
              <mark
                className="px-0.5 text-inherit"
                style={{ background: 'var(--diff-del-char)', borderRadius: 3 }}
              >
                {expMid}
              </mark>
            )}
            {suffix}
          </div>
          <div className="p-2 break-all" style={{ background: 'var(--diff-add-bg)' }}>
            <div className="mb-1 font-sans text-[10px] font-semibold" style={{ color: 'var(--pass-strong)' }}>
              Actual
            </div>
            {prefix}
            {actMid && (
              <mark
                className="px-0.5 text-inherit"
                style={{ background: 'var(--diff-add-char)', borderRadius: 3 }}
              >
                {actMid}
              </mark>
            )}
            {suffix}
          </div>
        </div>
      )}
    </div>
  );
}
