import { useState } from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  type Edge,
  type EdgeProps,
} from '@xyflow/react';
import { Plus, X } from 'lucide-react';
import { getPortColor } from './portConstants';

export interface VeriKnotEdgeData extends Record<string, unknown> {
  source_port: string;
  isRunning?: boolean;
  readOnly?: boolean;
  onInsertBetween?: (edgeId: string, source: string, target: string, port: string) => void;
  onDeleteEdge?: (edgeId: string) => void;
}

export type VeriKnotFlowEdge = Edge<VeriKnotEdgeData, 'veriknot'>;

export function VeriKnotEdge({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  selected,
  data,
}: EdgeProps<VeriKnotFlowEdge>) {
  const [hovered, setHovered] = useState(false);
  const port = data?.source_port ?? 'pass';
  const isRunning = Boolean(data?.isRunning);
  const readOnly = Boolean(data?.readOnly);

  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  const stroke = selected ? 'var(--accent)' : getPortColor(port);
  const showPermanentLabel = port === 'fail' || port === 'always';

  return (
    <>
      {/* Wider invisible hit path for effortless hover/click */}
      <path
        d={edgePath}
        fill="none"
        stroke="transparent"
        strokeWidth={18}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      />
      <BaseEdge
        id={id}
        path={edgePath}
        className={isRunning ? 'vk-edge-running' : undefined}
        style={{
          stroke,
          strokeWidth: selected ? 2.5 : 1.75,
        }}
      />

      <EdgeLabelRenderer>
        <div
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          className="nodrag nopan pointer-events-auto absolute flex items-center gap-1"
          style={{
            transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
          }}
        >
          {(showPermanentLabel || hovered) && (
            <span
              className="border px-1.5 py-0.5 text-[11px] font-medium leading-none"
              style={{
                background: 'var(--bg-canvas)',
                borderColor: 'var(--border)',
                color: getPortColor(port),
                borderRadius: 'var(--radius-chip)',
              }}
            >
              {port}
            </span>
          )}

          {!readOnly && hovered && (
            <div
              className="flex items-center gap-0.5 border p-0.5"
              style={{
                background: 'var(--surface-1)',
                borderColor: 'var(--border-strong)',
                borderRadius: 'var(--radius-control)',
                boxShadow: 'var(--shadow-node)',
              }}
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  data?.onInsertBetween?.(id, source, target, port);
                }}
                aria-label="Insert step on this connection"
                title="Insert step"
                className="inline-flex h-5 w-5 items-center justify-center"
                style={{ color: 'var(--accent)' }}
              >
                <Plus className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  data?.onDeleteEdge?.(id);
                }}
                aria-label="Delete connection"
                title="Delete connection"
                className="inline-flex h-5 w-5 items-center justify-center"
                style={{ color: 'var(--fail)' }}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}
