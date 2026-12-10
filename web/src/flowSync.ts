import yaml from 'js-yaml';
import type { Edge } from '@xyflow/react';
import type { VeriKnotFlowNode } from './components/canvas/VeriKnotNode';
import type { EdgeSpec, FlowSpec, NodeSpec, RunStatus } from './types';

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
  statusByNode?: Record<string, { status: RunStatus; durationMs: number }>,
  runningNodeId?: string | null
): { nodes: VeriKnotFlowNode[]; edges: Edge[] } {
  const nodes: VeriKnotFlowNode[] = spec.nodes.map((n, idx) => {
    const info = statusByNode?.[n.id];
    return {
      id: n.id,
      type: 'veriknot',
      position: n.position ?? { x: 80 + idx * 310, y: 140 },
      data: {
        spec: n,
        runStatus: info?.status,
        durationMs: info?.durationMs,
        isRunning: runningNodeId === n.id,
      },
    };
  });

  const edges: Edge[] = spec.edges.map((e, i) => {
    const port = e.source_port || 'pass';
    const stroke =
      port === 'fail'
        ? 'var(--vk-fail)'
        : port === 'always'
        ? 'var(--vk-pending)'
        : 'var(--vk-pass)';
    return {
      id: e.id || `edge-${e.from}-${e.to}-${port}-${i}`,
      source: e.from,
      sourceHandle: port,
      target: e.to,
      label: port,
      animated: port === 'pass',
      style: { stroke, strokeWidth: 1.75 },
      data: { source_port: port },
    };
  });

  return { nodes, edges };
}

export function graphToFlowSpec(
  baseSpec: FlowSpec,
  nodes: VeriKnotFlowNode[],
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
    source_port: String(
      e.sourceHandle ??
        (e.data as { source_port?: string } | undefined)?.source_port ??
        e.label ??
        'pass'
    ),
    to: e.target,
  }));

  return {
    ...baseSpec,
    nodes: updatedNodes,
    edges: updatedEdges,
  };
}
