import { useState, type ReactNode } from 'react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import {
  AlertCircle,
  Check,
  Copy,
  FastForward,
  Infinity as InfinityIcon, // di-rename agar tidak menimpa global Infinity
  Loader2,
  Maximize2,
  Minus,
  Play,
  Plus,
  Power,
  Trash2,
  X,
} from 'lucide-react';
import { getNodeMeta } from '../../lib/nodeMeta';
import type { NodeExecutionResult, NodeSpec } from '../../types';
import { INPUT_PORT_TOP_PX, OUTPUT_PORTS, type OutputPortId } from './portConstants';

/**
 * VeriKnot node, versi lembut.
 *
 * - Kartu berbentuk kapsul besar (radius 18px), bukan kotak bertepi tajam.
 * - Ikon bulat berwarna sesuai tipe; status hidup sebagai lencana kecil di
 *   pojok ikon (seperti indikator kehadiran), bukan elemen terpisah.
 * - Informasi teknis (method, URL) berupa teks biasa, tanpa kotak-kotak kecil.
 * - Semua kontrol bulat: toolbar berbentuk pil, port bulat, tombol tambah bulat.
 * - Tinggi minimum 104px agar posisi port (24/52/80) tetap sejajar.
 */

export interface VeriKnotNodeData extends Record<string, unknown> {
  spec: NodeSpec;
  runResult?: NodeExecutionResult;
  isRunning?: boolean;
  isPinned?: boolean;
  connectedPorts: string[];
  readOnly?: boolean;
  onAddFromPort?: (sourceNodeId: string, port: OutputPortId) => void;
  onRunNode?: (nodeId: string) => void;
  onRunUpToNode?: (nodeId: string) => void;
  onDuplicateNode?: (nodeId: string) => void;
  onDeleteNode?: (nodeId: string) => void;
  onToggleDisableNode?: (nodeId: string) => void;
  onExpandNode?: (nodeId: string) => void;
}

export type VeriKnotFlowNode = Node<VeriKnotNodeData, 'veriknot'>;

const HTTP_METHOD_TONES: Record<string, { color: string; background: string }> = {
  GET: { color: 'var(--method-get)', background: 'var(--method-get-soft)' },
  POST: { color: 'var(--method-post)', background: 'var(--method-post-soft)' },
  PUT: { color: 'var(--method-put)', background: 'var(--method-put-soft)' },
  PATCH: { color: 'var(--method-patch)', background: 'var(--method-patch-soft)' },
  DELETE: { color: 'var(--method-delete)', background: 'var(--method-delete-soft)' },
  HEAD: { color: 'var(--method-head)', background: 'var(--method-head-soft)' },
};

const CARD_RADIUS = 18;
const MAX_DOTS = 10;

/* ------------------------------------------------------------------ */
/* Baris detail per tipe node                                          */
/* ------------------------------------------------------------------ */
interface NodeDetail {
  tag?: string;
  text: string;
  empty: string;
  mono?: boolean;
  isMethod?: boolean;
}

const str = (v: unknown): string => (v == null ? '' : String(v));

function describeNode(
  spec: NodeSpec,
  ctx: { method: string; url: string; varsCount: number; assertionsCount: number },
): NodeDetail {
  const cfg = (spec.config ?? {}) as Record<string, unknown>;
  switch (spec.type) {
    case 'http_act':
      return { tag: ctx.method, text: ctx.url, empty: 'No URL configured', mono: true, isMethod: true };
    case 'cli_act':
      return { tag: 'CLI', text: str(cfg.command), empty: 'No command configured', mono: true };
    case 'adapter_act':
      return {
        tag: str(cfg.framework ?? 'junit').replace('_', ' ').toUpperCase(),
        text: str(cfg.command) || str(cfg.cwd),
        empty: 'Default runner',
        mono: true,
      };
    case 'graphql_act':
      return {
        tag: 'GQL',
        text: str(cfg.operation_name) || str(cfg.url),
        empty: 'No endpoint configured',
        mono: true,
      };
    case 'ws_act':
      return { tag: 'WS', text: str(cfg.url), empty: 'No WebSocket URL', mono: true };
    case 'browser_act':
      return {
        tag: 'E2E',
        text: str(cfg.url) || `${Array.isArray(cfg.steps) ? cfg.steps.length : 0} steps`,
        empty: '',
        mono: true,
      };
    case 'tcp_act':
    case 'tls_act': {
      const host = str(cfg.host);
      const port = str(cfg.port ?? (spec.type === 'tls_act' ? 443 : 80));
      return {
        tag: spec.type === 'tcp_act' ? 'TCP' : 'TLS',
        text: host ? `${host}:${port}` : '',
        empty: 'No host configured',
        mono: true,
      };
    }
    case 'dns_act':
      return { tag: 'DNS', text: str(cfg.host), empty: 'No host configured', mono: true };
    case 'delay':
      return { text: `Wait ${str(cfg.duration_ms ?? 1000)} ms`, empty: '', mono: true };
    case 'subflow':
      return {
        text: cfg.flow_id ? `Flow: ${str(cfg.flow_id)}` : '',
        empty: 'No subflow selected',
        mono: true,
      };
    case 'arrange':
      return { text: ctx.varsCount === 1 ? '1 variable' : `${ctx.varsCount} variables`, empty: '' };
    default:
      // Node Assert: jumlah assertion sudah tampil di footer.
      return { text: '', empty: ctx.assertionsCount ? '' : 'No assertions yet' };
  }
}

/* ------------------------------------------------------------------ */
/* Lencana status di pojok ikon                                        */
/* ------------------------------------------------------------------ */
type Phase = 'idle' | 'running' | 'passed' | 'failed' | 'skipped';

const PHASE_LABEL: Record<Phase, string> = {
  idle: 'Not run',
  running: 'Running',
  passed: 'Passed',
  failed: 'Failed',
  skipped: 'Skipped',
};

const PHASE_COLOR: Record<Exclude<Phase, 'idle'>, string> = {
  running: 'var(--accent)',
  passed: 'var(--pass)',
  failed: 'var(--fail)',
  skipped: 'var(--text-faint)',
};

function StatusBadge({ phase }: { phase: Phase }) {
  if (phase === 'idle') return null;
  return (
    <span
      role="img"
      aria-label={PHASE_LABEL[phase]}
      title={PHASE_LABEL[phase]}
      className="absolute -bottom-0.5 -right-0.5 flex h-[18px] w-[18px] items-center justify-center rounded-full"
      style={{
        background: PHASE_COLOR[phase],
        color: 'var(--port-icon)',
        boxShadow: '0 0 0 2.5px var(--surface-1)',
      }}
    >
      {phase === 'running' && <Loader2 className="vk-spin h-2.5 w-2.5" strokeWidth={3} />}
      {phase === 'passed' && <Check className="h-2.5 w-2.5" strokeWidth={3.5} />}
      {phase === 'failed' && <X className="h-2.5 w-2.5" strokeWidth={3.5} />}
      {phase === 'skipped' && <Minus className="h-2.5 w-2.5" strokeWidth={3.5} />}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Titik hasil assertion                                               */
/* ------------------------------------------------------------------ */
type Dot = 'pass' | 'fail' | 'idle';

function AssertionDots({ results }: { results: Dot[] }) {
  const shown = results.slice(0, MAX_DOTS);
  const hidden = results.length - shown.length;
  return (
    <span className="inline-flex items-center gap-1" aria-hidden="true">
      {shown.map((r, i) => (
        <span
          key={i}
          className="h-1.5 w-1.5 rounded-full"
          style={{
            background:
              r === 'pass' ? 'var(--pass)' : r === 'fail' ? 'var(--fail)' : 'var(--border-strong)',
          }}
        />
      ))}
      {hidden > 0 && (
        <span className="ml-0.5 font-mono text-[10px] tabular-nums" style={{ color: 'var(--text-faint)' }}>
          +{hidden}
        </span>
      )}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Tombol toolbar                                                      */
/* ------------------------------------------------------------------ */
function ToolButton({
  label,
  title,
  onClick,
  disabled,
  tone = 'muted',
  danger,
  children,
}: {
  label: string;
  title: string;
  onClick: () => void;
  disabled?: boolean;
  tone?: 'muted' | 'accent' | 'pending';
  danger?: boolean;
  children: ReactNode;
}) {
  const toneClass =
    tone === 'accent'
      ? 'text-[color:var(--accent)]'
      : tone === 'pending'
        ? 'text-[color:var(--pending)]'
        : 'text-[color:var(--text-muted)]';
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      aria-label={label}
      title={title}
      className={`${danger
        ? 'hover:bg-[var(--fail-soft)] hover:text-[color:var(--fail)]'
        : 'hover:bg-[var(--surface-2)] hover:text-[color:var(--text)]'
        } ${toneClass} inline-flex h-7 w-7 items-center justify-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)] disabled:opacity-50`}
    >
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Node                                                                */
/* ------------------------------------------------------------------ */
export function VeriKnotNode({ data, selected }: NodeProps<VeriKnotFlowNode>) {
  const [hovered, setHovered] = useState(false);
  const {
    spec,
    runResult,
    isRunning,
    isPinned,
    connectedPorts,
    readOnly,
    onAddFromPort,
    onRunNode,
    onRunUpToNode,
    onDuplicateNode,
    onDeleteNode,
    onToggleDisableNode,
    onExpandNode,
  } = data;

  const meta = getNodeMeta(spec);
  const Icon = meta.Icon;
  const typeColor = `var(--node-${meta.group.toLowerCase()})`;
  const typeColorSoft = `var(--node-${meta.group.toLowerCase()}-soft)`;
  const disabled = Boolean(spec.config?.disabled);
  const status = runResult?.status;
  const isFailed = status === 'FAILED' || status === 'ERROR';
  const failedAssertion = runResult?.assertions.find((assertion) => !assertion.passed);
  const failureSummary = failedAssertion
    ? `Expected ${failedAssertion.expected}, got ${failedAssertion.actual}`
    : runResult?.error?.replace(/\s+/g, ' ').trim() ||
    (runResult?.output?.status_code != null
      ? `Request failed with HTTP ${runResult.output.status_code}`
      : 'Execution failed');

  const assertionsCount = spec.assertions?.length ?? 0;
  const passedAssertions = runResult ? runResult.assertions.filter((a) => a.passed).length : 0;
  const totalRunAssertions = runResult?.assertions.length ?? 0;

  const method = String(spec.config?.method ?? 'GET');
  const methodTone = HTTP_METHOD_TONES[method.toUpperCase()] ?? HTTP_METHOD_TONES.GET;
  const url = String(spec.config?.url ?? '');
  const showTypeLabel =
    (spec.name || spec.id).trim().toLowerCase() !== meta.label.trim().toLowerCase();
  const varsCount =
    spec.config?.vars && typeof spec.config.vars === 'object'
      ? Object.keys(spec.config.vars as Record<string, unknown>).length
      : 0;

  const detail = describeNode(spec, { method, url, varsCount, assertionsCount });
  const detailLine = detail.text || detail.empty;

  const phase: Phase = isRunning
    ? 'running'
    : status === 'PASSED'
      ? 'passed'
      : isFailed
        ? 'failed'
        : status
          ? 'skipped'
          : 'idle';

  /* --- hasil assertion --- */
  const dots: Dot[] =
    runResult && totalRunAssertions > 0
      ? runResult.assertions.map((a) => (a.passed ? 'pass' : 'fail'))
      : Array.from({ length: assertionsCount }, () => 'idle');
  const hasRunResults = Boolean(runResult && totalRunAssertions > 0);
  const tallyLabel = hasRunResults
    ? `${passedAssertions} of ${totalRunAssertions} passed`
    : assertionsCount === 1
      ? '1 assertion'
      : `${assertionsCount} assertions`;
  const tallyFailed = hasRunResults && passedAssertions < totalRunAssertions;
  const showTally = !isFailed && dots.length > 0;
  const showDuration = Boolean(runResult) && !isRunning && runResult?.duration_ms != null;

  /* --- tampilan kartu --- */
  const borderColor = isFailed
    ? 'var(--fail)'
    : isRunning
      ? 'var(--accent)'
      : status === 'PASSED'
        ? 'color-mix(in srgb, var(--pass) 50%, var(--border))'
        : selected
          ? 'var(--border-strong)'
          : 'var(--border)';

  const ringShadow = selected
    ? 'var(--shadow-selected-node)'
    : isFailed
      ? '0 0 0 3px var(--fail-soft)'
      : hovered
        ? 'var(--shadow-node-hover)'
        : 'var(--shadow-node)';

  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className="relative select-none"
      style={{
        width: 280,
        minHeight: 112,
        opacity: disabled ? 0.55 : 1,
        transition:
          'box-shadow var(--dur-base) var(--ease-out), border-color var(--dur-base) var(--ease-out)',
      }}
    >
      {/* Toolbar berbentuk pil, di tengah atas node */}
      {!readOnly && (hovered || selected) && (
        <div
          className="nodrag nopan absolute -top-11 left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-full border p-1"
          style={{
            zIndex: 'var(--z-toolbar)' as unknown as number,
            background: 'var(--surface-1)',
            borderColor: 'var(--border)',
            boxShadow: 'var(--shadow-float, var(--shadow-node))',
          }}
        >
          {onRunNode && (
            <ToolButton
              label={`Run step ${spec.id}`}
              title="Run this step"
              tone="accent"
              disabled={isRunning}
              onClick={() => onRunNode(spec.id)}
            >
              {isRunning ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5" fill="currentColor" />
              )}
            </ToolButton>
          )}
          {onRunUpToNode && (
            <ToolButton
              label={`Run up to ${spec.id}`}
              title="Run up to this node"
              disabled={isRunning}
              onClick={() => onRunUpToNode(spec.id)}
            >
              <FastForward className="h-3.5 w-3.5" />
            </ToolButton>
          )}
          <ToolButton
            label={disabled ? `Enable ${spec.id}` : `Disable ${spec.id}`}
            title={disabled ? 'Enable step' : 'Disable step'}
            tone={disabled ? 'pending' : 'muted'}
            onClick={() => onToggleDisableNode?.(spec.id)}
          >
            <Power className="h-3.5 w-3.5" />
          </ToolButton>
          <ToolButton
            label={`Duplicate ${spec.id}`}
            title="Duplicate (Ctrl/Cmd+D)"
            onClick={() => onDuplicateNode?.(spec.id)}
          >
            <Copy className="h-3.5 w-3.5" />
          </ToolButton>
          <ToolButton
            label={`Expand ${spec.id}`}
            title="Open detailed view"
            onClick={() => onExpandNode?.(spec.id)}
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </ToolButton>
          <span aria-hidden="true" className="mx-1 h-4 w-px" style={{ background: 'var(--border)' }} />
          <ToolButton
            danger
            label={`Delete ${spec.id}`}
            title="Delete (Del)"
            onClick={() => onDeleteNode?.(spec.id)}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </ToolButton>
        </div>
      )}

      {/* Kartu */}
      <div
        className={`relative flex min-h-[104px] flex-col justify-center gap-2.5 px-3.5 py-3.5 ${isRunning ? 'vk-node-running' : ''
          }`}
        style={{
          background: 'var(--surface-1)',
          border: `${isFailed ? 1.5 : 1}px ${disabled ? 'dashed' : 'solid'} ${borderColor}`,
          borderRadius: CARD_RADIUS,
          boxShadow: ringShadow,
        }}
      >
        {/* Header: ikon bulat + teks */}
        <div className="flex items-center gap-3">
          <div className="relative h-10 w-10 shrink-0">
            <div
              className="flex h-full w-full items-center justify-center rounded-full"
              style={{ background: typeColorSoft, color: typeColor }}
            >
              <Icon className="h-5 w-5" />
            </div>
            <StatusBadge phase={phase} />
          </div>

          <div className="min-w-0 flex-1">
            {(showTypeLabel || spec.teardown) && (
              <div className="flex items-center gap-1.5">
                {showTypeLabel && (
                  <div
                    className="truncate text-[11px] font-medium leading-none"
                    style={{ color: typeColor }}
                  >
                    {meta.label}
                  </div>
                )}
                {spec.teardown && (
                  <span
                    className="shrink-0 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider"
                    style={{
                      background: 'var(--warn-soft, rgba(245, 158, 11, 0.14))',
                      color: 'var(--warn, #d97706)',
                      borderRadius: 'var(--radius-chip)',
                    }}
                    title="Teardown / Finally step (always runs even on failure)"
                  >
                    Finally
                  </span>
                )}
                {isPinned && (
                  <span
                    className="shrink-0 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider"
                    style={{
                      background: 'var(--accent-soft)',
                      color: 'var(--accent)',
                      borderRadius: 'var(--radius-chip)',
                    }}
                    title="Pinned output active for interactive runs"
                  >
                    Pinned
                  </span>
                )}
              </div>
            )}
            <div
              className={`truncate text-[14px] font-semibold leading-snug ${showTypeLabel || spec.teardown ? 'mt-1' : ''}`}
              style={{ color: 'var(--text)' }}
              title={spec.name || spec.id}
            >
              {spec.name || spec.id}
            </div>

            {detailLine && (
              <div className="mt-0.5 flex min-w-0 items-baseline gap-1.5">
                {detail.tag && (
                  <span
                    className="shrink-0 font-mono text-[11px] font-semibold"
                    style={{ color: detail.isMethod ? methodTone.color : 'var(--text-muted)' }}
                  >
                    {detail.tag}
                  </span>
                )}
                <span
                  className={`truncate text-[12px] ${detail.mono ? 'font-mono' : ''}`}
                  style={{ color: detail.text ? 'var(--text-muted)' : 'var(--text-faint)' }}
                  title={detail.text}
                >
                  {detailLine}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Gagal: ringkasan di dalam blok lembut */}
        {isFailed && runResult ? (
          <div
            className="flex min-w-0 items-center gap-2 rounded-xl px-2.5 py-1.5"
            style={{ background: 'var(--fail-soft)', color: 'var(--fail-strong)' }}
            title={failureSummary}
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 flex-1 truncate font-mono text-[11px]">{failureSummary}</span>
            {showDuration && (
              <span className="shrink-0 font-mono text-[11px] tabular-nums opacity-80">
                {runResult.duration_ms}ms
              </span>
            )}
          </div>
        ) : showTally || showDuration ? (
          <div className="flex items-center justify-between gap-2 pl-[52px]">
            {showTally ? (
              <span className="inline-flex min-w-0 items-center gap-2" title={tallyLabel}>
                <AssertionDots results={dots} />
                <span
                  className="truncate text-[12px] tabular-nums"
                  style={{ color: tallyFailed ? 'var(--fail-strong)' : 'var(--text-muted)' }}
                >
                  {tallyLabel}
                </span>
              </span>
            ) : (
              <span />
            )}
            {showDuration && (
              <span
                className="shrink-0 font-mono text-[11px] tabular-nums"
                style={{ color: 'var(--text-faint)' }}
              >
                {runResult?.duration_ms}ms
              </span>
            )}
          </div>
        ) : null}
      </div>

      {/* Port input: lingkaran kosong di tepi kiri */}
      <Handle
        type="target"
        position={Position.Left}
        className="vk-handle"
        aria-label={`Input for ${spec.name || spec.id}`}
        title={`Input for ${spec.name || spec.id}`}
        style={{
          top: INPUT_PORT_TOP_PX,
          left: -14,
          width: 28,
          height: 28,
          zIndex: 10,
          background: 'transparent',
          border: 'none',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <span
          className="vk-handle-dot"
          style={{
            width: 12,
            height: 12,
            borderRadius: '9999px',
            background: 'var(--surface-1)',
            border: '2px solid var(--border-strong)',
            pointerEvents: 'none',
          }}
        />
      </Handle>

      {/* Port output: terhubung = terisi, belum = kosong */}
      {OUTPUT_PORTS.map((port) => {
        const isConnected = connectedPorts.includes(port.id);
        const PortIcon = port.id === 'pass' ? Check : port.id === 'fail' ? X : InfinityIcon;

        return (
          <div key={port.id}>
            <Handle
              type="source"
              id={port.id}
              position={Position.Right}
              className="vk-handle"
              aria-label={`${port.label} output port for ${spec.name || spec.id}`}
              title={`${port.label} output port for ${spec.name || spec.id}${isConnected ? '' : ' (not connected)'
                }`}
              style={{
                top: port.topPx,
                right: -14,
                width: 28,
                height: 28,
                zIndex: 10,
                background: 'transparent',
                border: 'none',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <span
                className="vk-handle-dot flex items-center justify-center"
                style={{
                  width: 16,
                  height: 16,
                  borderRadius: '9999px',
                  background: isConnected ? port.colorVar : 'var(--surface-1)',
                  border: `2px solid ${port.colorVar}`,
                  color: isConnected ? 'var(--port-icon)' : port.colorVar,
                  pointerEvents: 'none',
                }}
              >
                <PortIcon className="h-2 w-2" strokeWidth={3.5} />
              </span>
            </Handle>

            {!readOnly && !isConnected && hovered && (
              <div
                className="pointer-events-none absolute flex items-center"
                style={{
                  top: port.topPx,
                  left: 'calc(100% + 12px)',
                  transform: 'translateY(-50%)',
                }}
              >
                <span
                  aria-hidden="true"
                  className="h-0 w-3 border-t border-dashed"
                  style={{ borderColor: port.colorVar }}
                />
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onAddFromPort?.(spec.id, port.id);
                  }}
                  aria-label={`Add step connected to ${port.label} port`}
                  title={`Add step on ${port.label}`}
                  className="nodrag nopan pointer-events-auto ml-1 inline-flex h-5 w-5 items-center justify-center rounded-full border border-dashed transition-colors hover:bg-[var(--surface-2)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                  style={{
                    background: 'var(--surface-1)',
                    borderColor: port.colorVar,
                    color: port.colorVar,
                  }}
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}