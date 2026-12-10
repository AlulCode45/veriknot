import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import {
  CheckCircle2,
  Clock,
  Globe,
  MinusCircle,
  ShieldCheck,
  SlidersHorizontal,
  XCircle,
} from 'lucide-react';
import type { NodeSpec, RunStatus } from '../../types';

export interface VeriKnotNodeData extends Record<string, unknown> {
  spec: NodeSpec;
  runStatus?: RunStatus;
  durationMs?: number;
  isRunning?: boolean;
}

export type VeriKnotFlowNode = Node<VeriKnotNodeData, 'veriknot'>;

function statusVisual(status?: RunStatus, isRunning?: boolean) {
  if (isRunning) {
    return {
      label: 'RUNNING',
      color: 'var(--vk-pending)',
      bg: 'var(--vk-pending-bg)',
      border: 'var(--vk-pending-border)',
      Icon: Clock,
    };
  }
  switch (status) {
    case 'PASSED':
      return {
        label: 'PASS',
        color: 'var(--vk-pass)',
        bg: 'var(--vk-pass-bg)',
        border: 'var(--vk-pass-border)',
        Icon: CheckCircle2,
      };
    case 'FAILED':
    case 'ERROR':
      return {
        label: status === 'ERROR' ? 'ERR' : 'FAIL',
        color: 'var(--vk-fail)',
        bg: 'var(--vk-fail-bg)',
        border: 'var(--vk-fail-border)',
        Icon: XCircle,
      };
    case 'SKIPPED':
      return {
        label: 'SKIP',
        color: 'var(--vk-skipped)',
        bg: 'var(--vk-skipped-bg)',
        border: 'var(--vk-skipped-border)',
        Icon: MinusCircle,
      };
    default:
      return null;
  }
}

export function VeriKnotNode({ data, selected }: NodeProps<VeriKnotFlowNode>) {
  const { spec, runStatus, durationMs, isRunning } = data;
  const status = statusVisual(runStatus, isRunning);

  const roleColor =
    spec.type === 'arrange'
      ? 'var(--vk-role-arrange)'
      : spec.type === 'assert'
      ? 'var(--vk-role-assert)'
      : 'var(--vk-role-act)';

  const TypeIcon =
    spec.type === 'arrange'
      ? SlidersHorizontal
      : spec.type === 'assert'
      ? ShieldCheck
      : Globe;

  const method = String(spec.config?.method ?? 'GET');
  const url = String(spec.config?.url ?? '');
  const varsCount =
    spec.config?.vars && typeof spec.config.vars === 'object'
      ? Object.keys(spec.config.vars as Record<string, unknown>).length
      : 0;
  const assertionsCount = spec.assertions?.length ?? 0;

  return (
    <div
      className="relative w-64 border text-left transition-colors"
      style={{
        background: 'var(--vk-bg-panel)',
        borderColor: selected
          ? 'var(--vk-accent)'
          : status
          ? status.border
          : 'var(--vk-border-strong)',
        borderRadius: 'var(--vk-radius-md)',
        boxShadow: selected ? '0 0 0 1px var(--vk-accent)' : 'none',
      }}
    >
      {/* Left Input Handle */}
      <Handle
        type="target"
        position={Position.Left}
        aria-label={`Input for ${spec.id}`}
        style={{
          width: 9,
          height: 9,
          background: 'var(--vk-bg-elevated)',
          border: '1.5px solid var(--vk-border-strong)',
          borderRadius: 2,
        }}
      />

      {/* Header */}
      <div
        className="flex items-center justify-between border-b px-2.5 py-1.5"
        style={{
          borderColor: 'var(--vk-border)',
          background: 'var(--vk-bg-elevated)',
          borderTopLeftRadius: 'var(--vk-radius-md)',
          borderTopRightRadius: 'var(--vk-radius-md)',
        }}
      >
        <div className="flex items-center gap-1.5">
          <TypeIcon className="h-3.5 w-3.5 shrink-0" style={{ color: roleColor }} />
          <span
            className="font-mono text-[10px] font-semibold uppercase tracking-wide"
            style={{ color: roleColor }}
          >
            {spec.aaa_role ?? spec.type}
          </span>
        </div>

        {status ? (
          <span
            className="inline-flex items-center gap-1 border px-1.5 py-0.5 font-mono text-[10px] font-semibold"
            style={{
              color: status.color,
              background: status.bg,
              borderColor: status.border,
              borderRadius: 'var(--vk-radius-sm)',
            }}
          >
            <status.Icon className="h-2.5 w-2.5" />
            {status.label}
          </span>
        ) : (
          <span
            className="font-mono text-[10px]"
            style={{ color: 'var(--vk-text-muted)' }}
          >
            IDLE
          </span>
        )}
      </div>

      {/* Body */}
      <div className="space-y-1 px-2.5 py-2">
        <div
          className="truncate text-xs font-semibold"
          style={{ color: 'var(--vk-text-primary)' }}
        >
          {spec.name || spec.id}
        </div>
        {spec.type === 'http_act' ? (
          <div
            className="flex items-center gap-1.5 truncate font-mono text-[11px]"
            style={{ color: 'var(--vk-text-secondary)' }}
          >
            <span
              className="shrink-0 px-1 py-0.5 text-[10px] font-semibold"
              style={{
                background: 'var(--vk-accent-subtle)',
                color: 'var(--vk-accent)',
                borderRadius: 'var(--vk-radius-sm)',
              }}
            >
              {method}
            </span>
            <span className="truncate">{url || '—'}</span>
          </div>
        ) : spec.type === 'arrange' ? (
          <div className="font-mono text-[11px]" style={{ color: 'var(--vk-text-secondary)' }}>
            {varsCount} variable{varsCount === 1 ? '' : 's'} arranged
          </div>
        ) : (
          <div className="font-mono text-[11px]" style={{ color: 'var(--vk-text-secondary)' }}>
            target: {String(spec.config?.target_node ?? 'upstream')}
          </div>
        )}
      </div>

      {/* Footer */}
      <div
        className="flex items-center justify-between border-t px-2.5 py-1.5 font-mono text-[10px] tabular-nums"
        style={{ borderColor: 'var(--vk-border)', color: 'var(--vk-text-muted)' }}
      >
        <span>
          {assertionsCount} assert{assertionsCount === 1 ? '' : 's'}
        </span>
        <span>{typeof durationMs === 'number' ? `${durationMs} ms` : '—'}</span>
      </div>

      {/* Distinct Output Ports: pass (circle), fail (diamond), always (square) */}
      <div
        className="flex items-center justify-end gap-3 border-t px-2.5 py-1 font-mono text-[9px]"
        style={{ borderColor: 'var(--vk-border)', color: 'var(--vk-text-muted)' }}
      >
        <span>pass</span>
        <span>fail</span>
        <span>always</span>
      </div>

      <Handle
        type="source"
        id="pass"
        position={Position.Right}
        aria-label={`Pass port for ${spec.id}`}
        style={{
          top: '36%',
          width: 9,
          height: 9,
          background: 'var(--vk-pass)',
          border: '1.5px solid var(--vk-bg-panel)',
          borderRadius: '9999px',
        }}
      />
      <Handle
        type="source"
        id="fail"
        position={Position.Right}
        aria-label={`Fail port for ${spec.id}`}
        style={{
          top: '58%',
          width: 9,
          height: 9,
          background: 'var(--vk-fail)',
          border: '1.5px solid var(--vk-bg-panel)',
          borderRadius: 1,
          transform: 'translate(50%, -50%) rotate(45deg)',
        }}
      />
      <Handle
        type="source"
        id="always"
        position={Position.Right}
        aria-label={`Always port for ${spec.id}`}
        style={{
          top: '80%',
          width: 9,
          height: 9,
          background: 'var(--vk-pending)',
          border: '1.5px solid var(--vk-bg-panel)',
          borderRadius: 2,
        }}
      />
    </div>
  );
}
