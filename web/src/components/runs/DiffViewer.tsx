import { CheckCircle2, Clock, RefreshCw, XCircle } from 'lucide-react';
import type { AssertionOutcome, FlowRunResult } from '../../types';

interface DiffViewerProps {
  run: FlowRunResult | null;
}

function renderCharDiff(expected: string, actual: string) {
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

  const expMid = expected.slice(prefixLen, expected.length - suffixLen);
  const actMid = actual.slice(prefixLen, actual.length - suffixLen);
  const commonPrefix = expected.slice(0, prefixLen);
  const commonSuffix = suffixLen > 0 ? expected.slice(expected.length - suffixLen) : '';

  return { commonPrefix, expMid, actMid, commonSuffix };
}

function GitAssertionDiff({ outcome }: { outcome: AssertionOutcome }) {
  const { commonPrefix, expMid, actMid, commonSuffix } = renderCharDiff(
    outcome.expected,
    outcome.actual
  );

  return (
    <div
      className="overflow-hidden border font-mono text-[11px]"
      style={{
        borderColor: 'var(--vk-fail-border)',
        borderRadius: 'var(--vk-radius-sm)',
      }}
    >
      {/* Expected (-) */}
      <div className="flex" style={{ background: 'var(--vk-diff-del-bg)' }}>
        <span
          className="w-7 shrink-0 select-none border-r px-1.5 py-1 text-right tabular-nums"
          style={{ borderColor: 'var(--vk-border)', color: 'var(--vk-text-muted)' }}
        >
          1
        </span>
        <span
          className="w-5 shrink-0 select-none px-1 py-1 text-center font-semibold"
          style={{ color: 'var(--vk-fail)' }}
        >
          -
        </span>
        <div className="min-w-0 flex-1 break-all py-1 pr-2" style={{ color: 'var(--vk-text-primary)' }}>
          <span>{commonPrefix}</span>
          {expMid && (
            <mark
              className="px-0.5 text-inherit"
              style={{ background: 'var(--vk-diff-del-char)', borderRadius: 2 }}
            >
              {expMid}
            </mark>
          )}
          <span>{commonSuffix}</span>
        </div>
      </div>

      {/* Actual (+) */}
      <div className="flex" style={{ background: 'var(--vk-diff-add-bg)' }}>
        <span
          className="w-7 shrink-0 select-none border-r px-1.5 py-1 text-right tabular-nums"
          style={{ borderColor: 'var(--vk-border)', color: 'var(--vk-text-muted)' }}
        >
          1
        </span>
        <span
          className="w-5 shrink-0 select-none px-1 py-1 text-center font-semibold"
          style={{ color: 'var(--vk-pass)' }}
        >
          +
        </span>
        <div className="min-w-0 flex-1 break-all py-1 pr-2" style={{ color: 'var(--vk-text-primary)' }}>
          <span>{commonPrefix}</span>
          {actMid && (
            <mark
              className="px-0.5 text-inherit"
              style={{ background: 'var(--vk-diff-add-char)', borderRadius: 2 }}
            >
              {actMid}
            </mark>
          )}
          <span>{commonSuffix}</span>
        </div>
      </div>
    </div>
  );
}

export function DiffViewer({ run }: DiffViewerProps) {
  if (!run) {
    return (
      <div className="p-4 text-xs" style={{ color: 'var(--vk-text-muted)' }}>
        Run the flow or pick a run from the left sidebar to inspect assertions and Expected vs Actual diffs.
      </div>
    );
  }

  const allAssertions = run.nodes.flatMap((n) => n.assertions);
  const passedCount = allAssertions.filter((a) => a.passed).length;
  const failedCount = allAssertions.length - passedCount;
  const isPass = run.status === 'PASSED';

  const alertStage = isPass ? 'RECOVERY' : 'FAILURE';

  return (
    <div className="space-y-3 p-3 text-xs">
      {/* Summary Strip */}
      <div
        className="flex items-center justify-between border px-2.5 py-2"
        style={{
          borderColor: isPass ? 'var(--vk-pass-border)' : 'var(--vk-fail-border)',
          background: isPass ? 'var(--vk-pass-bg)' : 'var(--vk-fail-bg)',
          borderRadius: 'var(--vk-radius-sm)',
        }}
      >
        <div className="flex items-center gap-1.5 font-mono font-semibold">
          {isPass ? (
            <CheckCircle2 className="h-3.5 w-3.5" style={{ color: 'var(--vk-pass)' }} />
          ) : (
            <XCircle className="h-3.5 w-3.5" style={{ color: 'var(--vk-fail)' }} />
          )}
          <span style={{ color: isPass ? 'var(--vk-pass)' : 'var(--vk-fail)' }}>
            {run.status}
          </span>
        </div>
        <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums">
          <span style={{ color: 'var(--vk-pass)' }}>{passedCount} pass</span>
          <span style={{ color: failedCount > 0 ? 'var(--vk-fail)' : 'var(--vk-text-muted)' }}>
            {failedCount} fail
          </span>
          <span style={{ color: 'var(--vk-text-secondary)' }}>{run.duration_ms} ms</span>
        </div>
      </div>

      {/* Alert State Timeline (PENDING -> FAILURE -> RECOVERY) */}
      <div
        className="border px-2.5 py-2"
        style={{
          borderColor: 'var(--vk-border)',
          background: 'var(--vk-bg-elevated)',
          borderRadius: 'var(--vk-radius-sm)',
        }}
      >
        <div className="mb-1.5 font-mono text-[10px] uppercase" style={{ color: 'var(--vk-text-muted)' }}>
          Alert State Machine
        </div>
        <div className="flex items-center justify-between font-mono text-[10px]">
          <span className="inline-flex items-center gap-1" style={{ color: 'var(--vk-pending)' }}>
            <Clock className="h-3 w-3" /> PENDING
          </span>
          <span style={{ color: 'var(--vk-border-strong)' }}>&rarr;</span>
          <span
            className="inline-flex items-center gap-1 font-semibold"
            style={{ color: alertStage === 'FAILURE' ? 'var(--vk-fail)' : 'var(--vk-text-muted)' }}
          >
            <XCircle className="h-3 w-3" /> FAILURE
          </span>
          <span style={{ color: 'var(--vk-border-strong)' }}>&rarr;</span>
          <span
            className="inline-flex items-center gap-1 font-semibold"
            style={{ color: alertStage === 'RECOVERY' ? 'var(--vk-recovery)' : 'var(--vk-text-muted)' }}
          >
            <RefreshCw className="h-3 w-3" /> RECOVERY
          </span>
        </div>
      </div>

      {/* Per-node results */}
      {run.nodes.map((node) => (
        <div
          key={node.node_id}
          className="space-y-2 border p-2.5"
          style={{
            borderColor: 'var(--vk-border)',
            background: 'var(--vk-bg-input)',
            borderRadius: 'var(--vk-radius-sm)',
          }}
        >
          <div className="flex items-center justify-between font-mono text-[11px]">
            <span className="font-semibold" style={{ color: 'var(--vk-text-primary)' }}>
              {node.node_id}
            </span>
            <span
              className="tabular-nums"
              style={{
                color:
                  node.status === 'PASSED'
                    ? 'var(--vk-pass)'
                    : node.status === 'SKIPPED'
                    ? 'var(--vk-skipped)'
                    : 'var(--vk-fail)',
              }}
            >
              {node.status} &bull; {node.duration_ms} ms
            </span>
          </div>

          {node.error && (
            <div
              className="border p-2 font-mono text-[11px]"
              style={{
                borderColor: 'var(--vk-fail-border)',
                background: 'var(--vk-fail-bg)',
                color: 'var(--vk-fail)',
                borderRadius: 'var(--vk-radius-sm)',
              }}
            >
              {node.error}
            </div>
          )}

          {node.assertions.map((a, idx) => (
            <div key={idx} className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px]">
                {a.passed ? (
                  <CheckCircle2 className="h-3 w-3 shrink-0" style={{ color: 'var(--vk-pass)' }} />
                ) : (
                  <XCircle className="h-3 w-3 shrink-0" style={{ color: 'var(--vk-fail)' }} />
                )}
                <span className="font-mono font-medium" style={{ color: 'var(--vk-text-primary)' }}>
                  {a.assertion_type}
                </span>
                <span className="truncate" style={{ color: 'var(--vk-text-secondary)' }}>
                  {a.message}
                </span>
              </div>
              {!a.passed && <GitAssertionDiff outcome={a} />}
            </div>
          ))}

          {node.output?.body && (
            <details className="pt-1">
              <summary className="cursor-pointer font-mono text-[10px]" style={{ color: 'var(--vk-text-muted)' }}>
                Response body ({node.output.truncated ? 'truncated 256KB' : `${node.output.body.length} chars`})
              </summary>
              <pre
                className="mt-1.5 max-h-36 overflow-auto border p-2 font-mono text-[10px]"
                style={{
                  borderColor: 'var(--vk-border)',
                  background: 'var(--vk-bg-panel)',
                  color: 'var(--vk-text-secondary)',
                  borderRadius: 'var(--vk-radius-sm)',
                }}
              >
                {node.output.body}
              </pre>
            </details>
          )}
        </div>
      ))}
    </div>
  );
}
