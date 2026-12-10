import yaml from 'js-yaml';
import type { Edge, Node } from '@xyflow/react';
import type { EdgeSpec, FlowSpec, NodeSpec, RunStatus } from './types';

export interface FlowNodeData extends Record<string, unknown> {
  label: string;
  spec: NodeSpec;
  runStatus?: RunStatus;
}

function nodeColors(nodeType: string, status?: RunStatus): { bg: string; border: string } {
  if (status === 'PASSED') return { bg: '#052e16', border: '#10b981' };
  if (status === 'FAILED' || status === 'ERROR') return { bg: '#450a0a', border: '#ef4444' };
  if (status === 'SKIPPED') return { bg: '#1e293b', border: '#64748b' };

  switch (nodeType) {
    case 'arrange':
      return { bg: '#1e1b4b', border: '#6366f1' };
    case 'assert':
      return { bg: '#064e3b', border: '#10b981' };
    default:
      return { bg: '#0f172a', border: '#3b82f6' };
  }
}

export function parseFlowYaml(raw: string): FlowSpec {
  const parsed = yaml.load(raw) as FlowSpec;
  if (!parsed || typeof parsed !== 'object' || !parsed.id) {
    throw new Error('Invalid Flow YAML: missing schema_version or id');
  }
  return {
    ...parsed,
    nodes: Array.isArray(parsed.nodes) ? parsed.nodes : [],
    edges: Array.isArray(parsed.edges) ? parsed.edges : [],
  };
}

export function dumpFlowYaml(spec: FlowSpec): string {
  return yaml.dump(spec, { noRefs: true, lineWidth: 100 });
}

export function flowSpecToGraph(
  spec: FlowSpec,
  statusByNode?: Record<string, RunStatus>
): { nodes: Node<FlowNodeData>[]; edges: Edge[] } {
  const nodes: Node<FlowNodeData>[] = spec.nodes.map((n, idx) => {
    const status = statusByNode?.[n.id];
    const colors = nodeColors(n.type, status);
    const title = n.name || n.id;
    const subtitle =
      n.type === 'http_act'
        ? `${String(n.config?.method ?? 'GET')} ${String(n.config?.url ?? '')}`
        : n.type;

    return {
      id: n.id,
      position: n.position ?? { x: 80 + idx * 290, y: 140 },
      data: {
        label: `${title}\n(${subtitle})`,
        spec: n,
        runStatus: status,
      },
      style: {
        background: colors.bg,
        color: '#f1f5f9',
        border: `1.5px solid ${colors.border}`,
        borderRadius: 12,
        padding: 12,
        fontSize: 12,
        fontWeight: 600,
        whiteSpace: 'pre-line',
        minWidth: 200,
      },
    };
  });

  const edges: Edge[] = spec.edges.map((e, i) => {
    const port = e.source_port || 'pass';
    const stroke = port === 'fail' ? '#ef4444' : port === 'always' ? '#f59e0b' : '#10b981';
    return {
      id: e.id || `edge-${e.from}-${e.to}-${i}`,
      source: e.from,
      target: e.to,
      label: port,
      animated: true,
      style: { stroke, strokeWidth: 2 },
      data: { source_port: port },
    };
  });

  return { nodes, edges };
}

export function graphToFlowSpec(
  baseSpec: FlowSpec,
  nodes: Node<FlowNodeData>[],
  edges: Edge[]
): FlowSpec {
  const updatedNodes: NodeSpec[] = nodes.map((n) => ({
    ...n.data.spec,
    id: n.id,
    position: {
      x: Math.round(n.position.x),
      y: Math.round(n.position.y),
    },
  }));

  const updatedEdges: EdgeSpec[] = edges.map((e) => ({
    from: e.source,
    source_port: String((e.data as { source_port?: string } | undefined)?.source_port ?? e.label ?? 'pass'),
    to: e.target,
  }));

  return {
    ...baseSpec,
    nodes: updatedNodes,
    edges: updatedEdges,
  };
}
