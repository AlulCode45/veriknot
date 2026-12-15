import { CheckCircle2, X, XCircle } from 'lucide-react';
import { getNodeTypeLabel } from '../../lib/nodeMeta';
import type { FlowRunResult, NodeOutput, NodeSpec } from '../../types';
import { DiffViewer } from '../runs/DiffViewer';
import { ResponseViewer } from '../runs/ResponseViewer';
import { NodeInspector } from './NodeInspector';

interface NodeDetailModalProps {
  node: NodeSpec | null;
  flowVars: Record<string, string>;
  lastRun: FlowRunResult | null;
  pinned?: boolean;
  onTogglePin?: (nodeId: string, output: NodeOutput) => void;
  onCopyJsonPath?: (expr: string) => void;
  onChangeNode: (updated: NodeSpec) => void;
  onClose: () => void;
}

export function NodeDetailModal({
  node,
  flowVars,
  lastRun,
  pinned,
  onTogglePin,
  onCopyJsonPath,
  onChangeNode,
  onClose,
}: NodeDetailModalProps) {
  if (!node) return null;

  const nodeRun = lastRun?.nodes.find((n) => n.node_id === node.id);
  const upstreamOutputs = (lastRun?.nodes ?? []).filter((n) => n.node_id !== node.id);

  return (
    <div
      className="fixed inset-0 flex items-center justify-center p-5"
      style={{ zIndex: 'var(--z-modal)', background: 'var(--backdrop)' }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Detailed view for ${node.name || node.id}`}
    >
      <div
        className="flex h-[82vh] w-[90vw] max-w-7xl flex-col overflow-hidden border"
        style={{
          background: 'var(--surface-1)',
          borderColor: 'var(--border-strong)',
          borderRadius: 'var(--radius-panel)',
          boxShadow: 'var(--shadow-float)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between border-b px-4 py-3"
          style={{ borderColor: 'var(--border)' }}
        >
          <div>
            <span className="text-[14px] font-semibold" style={{ color: 'var(--text)' }}>
              {node.name || node.id}
            </span>
            <span className="ml-2 text-[12px]" style={{ color: 'var(--text-muted)' }}>
              {getNodeTypeLabel(node.type, node.aaa_role)}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close detailed node view"
            className="inline-flex h-7 w-7 items-center justify-center"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 3-Column n8n-style Workspace: Input | Settings | Output */}
        <div className="grid flex-1 grid-cols-1 divide-y overflow-hidden lg:grid-cols-12 lg:divide-x lg:divide-y-0" style={{ borderColor: 'var(--border)' }}>
          {/* Column 1: Input Context */}
          <div className="flex flex-col overflow-y-auto p-4 lg:col-span-3" style={{ background: 'var(--bg-canvas)' }}>
            <h3 className="mb-3 text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
              Input &amp; upstream context
            </h3>
            <div className="space-y-3 text-[12px]">
              <div>
                <div className="mb-1 text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                  Flow variables
                </div>
                {Object.keys(flowVars).length === 0 ? (
                  <div style={{ color: 'var(--text-faint)' }}>None defined.</div>
                ) : (
                  <pre
                    className="overflow-auto border p-2 font-mono text-[11px]"
                    style={{
                      background: 'var(--surface-1)',
                      borderColor: 'var(--border)',
                      borderRadius: 'var(--radius-control)',
                    }}
                  >
                    {JSON.stringify(flowVars, null, 2)}
                  </pre>
                )}
              </div>

              <div>
                <div className="mb-1 text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                  Upstream extracted values
                </div>
                {upstreamOutputs.length === 0 ? (
                  <div style={{ color: 'var(--text-faint)' }}>Run the flow to inspect upstream outputs.</div>
                ) : (
                  <div className="space-y-2">
                    {upstreamOutputs.map((u) => (
                      <div
                        key={u.node_id}
                        className="border p-2"
                        style={{
                          background: 'var(--surface-1)',
                          borderColor: 'var(--border)',
                          borderRadius: 'var(--radius-control)',
                        }}
                      >
                        <div className="font-mono text-[11px] font-semibold" style={{ color: 'var(--text)' }}>
                          {u.node_id}
                        </div>
                        <pre className="mt-1 overflow-auto font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {JSON.stringify(u.extracted, null, 2)}
                        </pre>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Column 2: Settings (NodeInspector) */}
          <div className="overflow-hidden lg:col-span-5">
            <NodeInspector
              node={node}
              flowVars={flowVars}
              runResult={nodeRun}
              onChange={onChangeNode}
            />
          </div>

          {/* Column 3: Output & Assertions */}
          <div className="flex flex-col space-y-3 overflow-y-auto p-4 lg:col-span-4" style={{ background: 'var(--bg-canvas)' }}>
            <h3 className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
              Last run output
            </h3>
            {!nodeRun ? (
              <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                No output yet. Run the flow to inspect assertions and response payload for this step.
              </div>
            ) : (
              <>
                <div className="space-y-2">
                  {nodeRun.assertions.map((a, idx) => (
                    <div key={idx} className="space-y-1.5">
                      <div className="flex items-center gap-1.5 text-[12px]">
                        {a.passed ? (
                          <CheckCircle2 className="h-3.5 w-3.5" style={{ color: 'var(--pass)' }} />
                        ) : (
                          <XCircle className="h-3.5 w-3.5" style={{ color: 'var(--fail)' }} />
                        )}
                        <span className="font-medium">{a.assertion_type}</span>
                        <span style={{ color: 'var(--text-muted)' }}>{a.message}</span>
                      </div>
                      {!a.passed && <DiffViewer outcome={a} />}
                    </div>
                  ))}
                </div>
                <ResponseViewer
                  output={nodeRun.output}
                  nodeId={node.id}
                  pinned={pinned}
                  onTogglePin={
                    onTogglePin ? (out) => onTogglePin(node.id, out) : undefined
                  }
                  onCopyJsonPath={onCopyJsonPath}
                />
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
