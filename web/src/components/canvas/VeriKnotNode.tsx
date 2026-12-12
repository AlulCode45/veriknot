import { useState } from 'react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import {
  Check,
  Copy,
  Infinity,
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
import { StatusGlyph, StepGlyph } from '../ui/VeriKnotGlyphs';
import type { NodeExecutionResult, NodeSpec } from '../../types';
import { INPUT_PORT_TOP_PX, OUTPUT_PORTS, type OutputPortId } from './portConstants';

export interface VeriKnotNodeData extends Record<string, unknown> {
  spec: NodeSpec;
  runResult?: NodeExecutionResult;
  isRunning?: boolean;
  connectedPorts: string[];
  readOnly?: boolean;
  onAddFromPort?: (sourceNodeId: string, port: OutputPortId) => void;
  onRunNode?: (nodeId: string) => void;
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

export function VeriKnotNode({ data, selected }: NodeProps<VeriKnotFlowNode>) {
  const [hovered, setHovered] = useState(false);
  const {
    spec,
    runResult,
    isRunning,
    connectedPorts,
    readOnly,
    onAddFromPort,
    onRunNode,
    onDuplicateNode,
    onDeleteNode,
    onToggleDisableNode,
    onExpandNode,
  } = data;

  const meta = getNodeMeta(spec);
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
  const passedAssertions = runResult
    ? runResult.assertions.filter((a) => a.passed).length
    : 0;
  const totalRunAssertions = runResult?.assertions.length ?? 0;

  const showFooter =
    assertionsCount > 0 ||
    (runResult !== undefined && totalRunAssertions > 0) ||
    runResult !== undefined;

  const method = String(spec.config?.method ?? 'GET');
  const methodTone = HTTP_METHOD_TONES[method.toUpperCase()] ?? HTTP_METHOD_TONES.GET;
  const url = String(spec.config?.url ?? '');
  const showTypeLabel =
    (spec.name || spec.id).trim().toLowerCase() !== meta.label.trim().toLowerCase();
  const varsCount =
    spec.config?.vars && typeof spec.config.vars === 'object'
      ? Object.keys(spec.config.vars as Record<string, unknown>).length
      : 0;

  const borderColor = isFailed
    ? 'var(--fail)'
    : isRunning
    ? 'var(--accent)'
    : status === 'PASSED'
    ? 'var(--pass)'
    : selected
    ? 'var(--border-strong)'
    : 'var(--border)';

  const ringShadow = selected
    ? 'var(--shadow-selected-node)'
    : status === 'PASSED'
    ? '0 0 0 2px var(--pass-soft)'
    : status === 'FAILED' || status === 'ERROR'
    ? '0 0 0 2px var(--fail-soft)'
    : hovered
    ? 'var(--shadow-node-hover)'
    : 'var(--shadow-node)';

  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className="vk-node-frame relative select-none"
      style={{
        width: 280,
        minHeight: 112,
        opacity: disabled ? 0.55 : 1,
        transition: 'box-shadow var(--dur-base) var(--ease-out), border-color var(--dur-base) var(--ease-out)',
      }}
    >
      {/* Floating Hover / Select Toolbar */}
      {!readOnly && (hovered || selected) && (
        <div
          className="vk-node-toolbar nodrag nopan absolute -top-9 right-0 flex items-center gap-1 border px-1 py-1"
          style={{
            zIndex: 'var(--z-toolbar)',
            background: 'var(--surface-1)',
            borderColor: 'var(--border)',
            borderRadius: 'var(--radius-control)',
            boxShadow: 'var(--shadow-node)',
          }}
        >
          {onRunNode && (
            <button
              type="button"
              disabled={isRunning}
              onClick={(e) => {
                e.stopPropagation();
                onRunNode(spec.id);
              }}
              aria-label={`Run step ${spec.id}`}
              title="Run this step"
              className="inline-flex h-7 w-7 items-center justify-center transition-colors hover:opacity-80 disabled:opacity-50"
              style={{ color: 'var(--accent)' }}
            >
              {isRunning ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleDisableNode?.(spec.id);
            }}
            aria-label={disabled ? `Enable ${spec.id}` : `Disable ${spec.id}`}
            title={disabled ? 'Enable step' : 'Disable step'}
            className="inline-flex h-7 w-7 items-center justify-center transition-colors hover:opacity-80"
            style={{ color: disabled ? 'var(--pending)' : 'var(--text-muted)' }}
          >
            <Power className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDuplicateNode?.(spec.id);
            }}
            aria-label={`Duplicate ${spec.id}`}
            title="Duplicate (Ctrl/Cmd+D)"
            className="inline-flex h-7 w-7 items-center justify-center transition-colors hover:opacity-80"
            style={{ color: 'var(--text-muted)' }}
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onExpandNode?.(spec.id);
            }}
            aria-label={`Expand ${spec.id}`}
            title="Open detailed view"
            className="inline-flex h-7 w-7 items-center justify-center transition-colors hover:opacity-80"
            style={{ color: 'var(--text-muted)' }}
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDeleteNode?.(spec.id);
            }}
            aria-label={`Delete ${spec.id}`}
            title="Delete (Del)"
            className="vk-node-toolbar-delete ml-1 inline-flex h-7 w-7 items-center justify-center border-l pl-1 transition-colors"
            style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Main Card Surface */}
      <div
        className={`vk-node-card relative flex min-h-[104px] flex-col justify-between border px-3 py-3 ${
          isRunning ? 'vk-node-running' : ''
        }`}
        style={{
          background: 'var(--surface-1)',
          borderColor,
          borderWidth: isFailed ? 2 : selected || status ? 1.5 : 1,
          borderRadius: 'var(--radius-node)',
          boxShadow: ringShadow,
        }}
      >
        <span
          aria-hidden="true"
          className="absolute inset-y-0 left-0 w-[3px] rounded-l"
          style={{ background: isFailed ? 'var(--fail)' : typeColor }}
        />

        {/* Top-Right Status Badge (hidden when idle) */}
        {(isRunning || status) && (
          <div
            className="absolute -right-2 -top-2 z-10 flex items-center gap-1"
          >
            {status === 'PASSED' && !isRunning && runResult && (
              <span
                className="border px-1 font-mono text-[10px] leading-[14px] tabular-nums"
                title={`Completed in ${runResult.duration_ms}ms`}
                style={{
                  background: 'var(--surface-1)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-muted)',
                  borderRadius: 'var(--radius-chip)',
                }}
              >
                {runResult.duration_ms}ms
              </span>
            )}
            <span
              role="img"
              aria-label={
                isRunning
                  ? 'Running'
                  : status === 'PASSED'
                  ? 'Passed'
                  : isFailed
                  ? 'Failed'
                  : 'Skipped'
              }
              title={isRunning ? 'Running' : status}
              className="flex h-[18px] w-[18px] items-center justify-center rounded-full border-2"
              style={{
                borderColor: 'var(--surface-1)',
                background: isRunning
                  ? 'var(--accent)'
                  : status === 'PASSED'
                  ? 'var(--pass)'
                  : isFailed
                  ? 'var(--fail)'
                  : 'var(--text-faint)',
                color: 'var(--port-icon)',
              }}
            >
              {isRunning ? (
                <Loader2 className="vk-spin h-2.5 w-2.5" />
              ) : status === 'PASSED' ? (
                <StatusGlyph status="passed" className="h-3 w-3" />
              ) : isFailed ? (
                <StatusGlyph status="failed" className="h-3 w-3" />
              ) : (
                <Minus className="h-2.5 w-2.5" strokeWidth={3} />
              )}
            </span>
          </div>
        )}

        {/* Top Row: 32px Icon Tile + Title & Subtitle */}
        <div className="vk-node-heading flex items-start gap-2.5">
          <div
            className="vk-node-icon flex h-8 w-8 shrink-0 items-center justify-center"
            style={{
              background: typeColorSoft,
              color: typeColor,
              borderRadius: 'var(--radius-control)',
            }}
          >
            <StepGlyph type={meta.type} className="h-[18px] w-[18px]" />
          </div>

          <div className="min-w-0 flex-1 pt-0.5">
            {showTypeLabel && (
              <div
                className="vk-node-type mb-0.5 text-[10px] font-semibold uppercase tracking-[0.08em]"
                style={{ color: typeColor }}
              >
                {meta.label}
              </div>
            )}
            <div
              className="vk-node-title truncate text-[14px] font-semibold leading-tight"
              style={{ color: 'var(--text)' }}
              title={spec.name || spec.id}
            >
              {spec.name || spec.id}
            </div>

            {spec.type === 'http_act' ? (
              <div className="mt-1 flex items-center gap-1.5 text-[12px]">
                <span
                  className="shrink-0 px-1.5 py-0.5 font-mono text-[11px] font-semibold leading-none"
                  style={{
                    background: methodTone.background,
                    color: methodTone.color,
                    borderRadius: 'var(--radius-chip)',
                  }}
                >
                  {method}
                </span>
                <span
                  className="truncate font-mono text-[12px]"
                  style={{ color: 'var(--text-muted)' }}
                  title={url}
                >
                  {url || 'No URL configured'}
                </span>
              </div>
            ) : spec.type === 'cli_act' ? (
              <div className="mt-1 flex items-center gap-1.5 text-[12px]">
                <span
                  className="shrink-0 px-1.5 py-0.5 font-mono text-[11px] font-semibold leading-none"
                  style={{
                    background: 'var(--surface-2)',
                    color: 'var(--text-muted)',
                    borderRadius: 'var(--radius-chip)',
                  }}
                >
                  CLI
                </span>
                <span
                  className="truncate font-mono text-[12px]"
                  style={{ color: 'var(--text-muted)' }}
                  title={String(spec.config?.command ?? '')}
                >
                  {String(spec.config?.command ?? '') || 'No command configured'}
                </span>
              </div>
            ) : spec.type === 'adapter_act' ? (
              <div className="mt-1 flex items-center gap-1.5 text-[12px]">
                <span
                  className="shrink-0 px-1.5 py-0.5 font-mono text-[11px] font-semibold leading-none"
                  style={{
                    background: 'var(--surface-2)',
                    color: 'var(--text-muted)',
                    borderRadius: 'var(--radius-chip)',
                  }}
                >
                  {String(spec.config?.framework ?? 'junit')
                    .replace('_', ' ')
                    .toUpperCase()}
                </span>
                <span
                  className="truncate font-mono text-[12px]"
                  style={{ color: 'var(--text-muted)' }}
                  title={String(spec.config?.command || spec.config?.cwd || '')}
                >
                  {String(spec.config?.command ?? '') ||
                    String(spec.config?.cwd ?? '') ||
                    'Default runner'}
                </span>
              </div>
            ) : spec.type === 'graphql_act' ? (
              <div className="mt-1 flex items-center gap-1.5 text-[12px]">
                <span
                  className="shrink-0 px-1.5 py-0.5 font-mono text-[11px] font-semibold leading-none"
                  style={{
                    background: 'var(--surface-2)',
                    color: 'var(--text-muted)',
                    borderRadius: 'var(--radius-chip)',
                  }}
                >
                  GQL
                </span>
                <span
                  className="truncate font-mono text-[12px]"
                  style={{ color: 'var(--text-muted)' }}
                  title={String(spec.config?.url ?? '')}
                >
                  {String(spec.config?.operation_name ?? '') ||
                    String(spec.config?.url ?? '') ||
                    'No endpoint configured'}
                </span>
              </div>
            ) : spec.type === 'ws_act' ? (
              <div className="mt-1 flex items-center gap-1.5 text-[12px]">
                <span
                  className="shrink-0 px-1.5 py-0.5 font-mono text-[11px] font-semibold leading-none"
                  style={{
                    background: 'var(--surface-2)',
                    color: 'var(--text-muted)',
                    borderRadius: 'var(--radius-chip)',
                  }}
                >
                  WS
                </span>
                <span
                  className="truncate font-mono text-[12px]"
                  style={{ color: 'var(--text-muted)' }}
                  title={String(spec.config?.url ?? '')}
                >
                  {String(spec.config?.url ?? '') || 'No WebSocket URL'}
                </span>
              </div>
            ) : spec.type === 'browser_act' ? (
              <div className="mt-1 flex items-center gap-1.5 text-[12px]">
                <span
                  className="shrink-0 px-1.5 py-0.5 font-mono text-[11px] font-semibold leading-none"
                  style={{
                    background: 'var(--surface-2)',
                    color: 'var(--text-muted)',
                    borderRadius: 'var(--radius-chip)',
                  }}
                >
                  E2E
                </span>
                <span
                  className="truncate font-mono text-[12px]"
                  style={{ color: 'var(--text-muted)' }}
                  title={String(spec.config?.url ?? '')}
                >
                  {String(spec.config?.url ?? '') ||
                    `${Array.isArray(spec.config?.steps) ? spec.config.steps.length : 0} steps`}
                </span>
              </div>
            ) : spec.type === 'delay' ? (
              <p className="mt-1 truncate font-mono text-[12px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                Wait {String(spec.config?.duration_ms ?? 1000)} ms
              </p>
            ) : spec.type === 'subflow' ? (
              <p className="mt-1 truncate font-mono text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {spec.config?.flow_id ? `Flow: ${String(spec.config.flow_id)}` : 'No subflow selected'}
              </p>
            ) : spec.type === 'tcp_act' || spec.type === 'tls_act' ? (
              <div className="mt-1 flex items-center gap-1.5 text-[12px]">
                <span
                  className="shrink-0 px-1.5 py-0.5 font-mono text-[11px] font-semibold leading-none"
                  style={{
                    background: 'var(--surface-2)',
                    color: 'var(--text-muted)',
                    borderRadius: 'var(--radius-chip)',
                  }}
                >
                  {spec.type === 'tcp_act' ? 'TCP' : 'TLS'}
                </span>
                <span
                  className="truncate font-mono text-[12px] tabular-nums"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {String(spec.config?.host ?? '')
                    ? `${String(spec.config?.host)}:${String(spec.config?.port ?? (spec.type === 'tls_act' ? 443 : 80))}`
                    : 'No host configured'}
                </span>
              </div>
            ) : spec.type === 'dns_act' ? (
              <div className="mt-1 flex items-center gap-1.5 text-[12px]">
                <span
                  className="shrink-0 px-1.5 py-0.5 font-mono text-[11px] font-semibold leading-none"
                  style={{
                    background: 'var(--surface-2)',
                    color: 'var(--text-muted)',
                    borderRadius: 'var(--radius-chip)',
                  }}
                >
                  DNS
                </span>
                <span
                  className="truncate font-mono text-[12px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {String(spec.config?.host ?? '') || 'No host configured'}
                </span>
              </div>
            ) : spec.type === 'arrange' ? (
              <div className="mt-1 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {varsCount === 1 ? '1 variable' : `${varsCount} variables`}
              </div>
            ) : (
              <div className="mt-1 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {assertionsCount === 1 ? '1 assertion' : `${assertionsCount} assertions`}
              </div>
            )}
          </div>
        </div>

        {isFailed && runResult ? (
          <div
            className="vk-node-failure mt-2 flex min-w-0 items-center border-t pt-1.5 font-mono text-[11px]"
            style={{ borderColor: 'var(--fail-soft)', color: 'var(--fail-strong)' }}
            title={failureSummary}
          >
            <span className="truncate">{failureSummary}</span>
          </div>
        ) : showFooter ? (
          <div className="vk-node-footer mt-2.5 flex items-center justify-between gap-2 pt-0.5">
            {runResult && totalRunAssertions > 0 ? (
              <span
                className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[12px] font-medium tabular-nums"
                style={{
                  background:
                    passedAssertions === totalRunAssertions ? 'var(--pass-soft)' : 'var(--fail-soft)',
                  color:
                    passedAssertions === totalRunAssertions
                      ? 'var(--pass-strong)'
                      : 'var(--fail-strong)',
                  borderRadius: 'var(--radius-chip)',
                }}
              >
                <StepGlyph type="assert" className="h-3 w-3" />
                {passedAssertions}/{totalRunAssertions} passed
              </span>
            ) : assertionsCount > 0 ? (
              <span
                className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[12px] font-medium tabular-nums"
                style={{
                  background: 'var(--surface-2)',
                  color: 'var(--text-muted)',
                  borderRadius: 'var(--radius-chip)',
                }}
              >
                <StepGlyph type="assert" className="h-3 w-3" />
                {assertionsCount === 1 ? '1 assertion' : `${assertionsCount} assertions`}
              </span>
            ) : (
              <span />
            )}

            {runResult && status !== 'PASSED' && (
              <span
                className="font-mono text-[12px] tabular-nums"
                style={{ color: 'var(--text-muted)' }}
              >
                {runResult.duration_ms}ms
              </span>
            )}
          </div>
        ) : null}
      </div>

      {/* Input Handle (Left, aligned center) */}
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
            background: 'var(--surface-2)',
            border: '1.5px solid var(--surface-1)',
            boxShadow: '0 0 0 1.5px var(--border-strong)',
            pointerEvents: 'none',
          }}
        />
      </Handle>

      {/* Output Handles (Right, fixed shared offsets: 24, 52, 80) */}
      {OUTPUT_PORTS.map((port) => {
        const isConnected = connectedPorts.includes(port.id);
        const PortIcon =
          port.id === 'pass' ? Check : port.id === 'fail' ? X : Infinity;

        return (
          <div key={port.id}>
            <Handle
              type="source"
              id={port.id}
              position={Position.Right}
              className="vk-handle"
              aria-label={`${port.label} output port for ${spec.name || spec.id}`}
              title={`${port.label} output port for ${spec.name || spec.id}`}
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
                className="vk-handle-dot"
                style={{
                  width: 12,
                  height: 12,
                  borderRadius: '9999px',
                  background: port.colorVar,
                  border: '1.5px solid var(--surface-1)',
                  boxShadow: `0 0 0 1px ${port.colorVar}`,
                  color: 'var(--port-icon)',
                  pointerEvents: 'none',
                }}
              >
                <PortIcon className="h-2 w-2" strokeWidth={2.5} />
              </span>
            </Handle>

            {!readOnly && !isConnected && hovered && (
              <div
                className="pointer-events-none absolute"
                style={{
                  top: port.topPx,
                  left: 'calc(100% + 18px)',
                  transform: 'translateY(-50%)',
                }}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onAddFromPort?.(spec.id, port.id);
                  }}
                  aria-label={`Add step connected to ${port.label} port`}
                  title={`Add step on ${port.label}`}
                  className="nodrag nopan pointer-events-auto inline-flex h-5 w-5 items-center justify-center rounded-full border transition-colors"
                  style={{
                    background: 'var(--surface-1)',
                    borderColor: port.colorVar,
                    color: port.colorVar,
                  }}
                >
                  <Plus className="h-2.5 w-2.5" />
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
