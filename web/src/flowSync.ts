import yaml from 'js-yaml';
import type { OutputPortId } from './components/canvas/portConstants';
import type { VeriKnotFlowEdge } from './components/canvas/VeriKnotEdge';
import type { VeriKnotFlowNode } from './components/canvas/VeriKnotNode';
import type { EdgeSpec, FlowRunResult, FlowSpec, NodeSpec } from './types';

export interface GraphCallbacks {
  readOnly?: boolean;
  running?: boolean;
  runningNodeId?: string | null;
  pinnedNodeIds?: Set<string>;
  onAddFromPort?: (sourceNodeId: string, port: OutputPortId) => void;
  onRunNode?: (nodeId: string) => void;
  onRunUpToNode?: (nodeId: string) => void;
  onDuplicateNode?: (nodeId: string) => void;
  onDeleteNode?: (nodeId: string) => void;
  onToggleDisableNode?: (nodeId: string) => void;
  onExpandNode?: (nodeId: string) => void;
  onInsertBetween?: (edgeId: string, source: string, target: string, port: string) => void;
  onDeleteEdge?: (edgeId: string) => void;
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
  runResult?: FlowRunResult | null,
  callbacks: GraphCallbacks = {}
): { nodes: VeriKnotFlowNode[]; edges: VeriKnotFlowEdge[] } {
  const resultMap = new Map(
    (runResult?.nodes ?? []).map((n) => [n.node_id, n])
  );

  const connectedByNode = new Map<string, string[]>();
  for (const e of spec.edges) {
    const list = connectedByNode.get(e.from) ?? [];
    list.push(e.source_port || 'pass');
    connectedByNode.set(e.from, list);
  }

  const nodes: VeriKnotFlowNode[] = spec.nodes.map((n, idx) => ({
    id: n.id,
    type: 'veriknot',
    position: n.position ?? { x: 80 + idx * 384, y: 192 },
    data: {
      spec: n,
      runResult: resultMap.get(n.id),
      isRunning: callbacks.runningNodeId
        ? callbacks.runningNodeId === n.id
        : Boolean(callbacks.running),
      isPinned: Boolean(callbacks.pinnedNodeIds?.has(n.id)),
      connectedPorts: connectedByNode.get(n.id) ?? [],
      readOnly: callbacks.readOnly,
      onAddFromPort: callbacks.onAddFromPort,
      onRunNode: callbacks.onRunNode,
      onRunUpToNode: callbacks.onRunUpToNode,
      onDuplicateNode: callbacks.onDuplicateNode,
      onDeleteNode: callbacks.onDeleteNode,
      onToggleDisableNode: callbacks.onToggleDisableNode,
      onExpandNode: callbacks.onExpandNode,
    },
  }));

  const edges: VeriKnotFlowEdge[] = spec.edges.map((e, i) => {
    const port = e.source_port || 'pass';
    return {
      id: e.id || `edge-${e.from}-${e.to}-${port}-${i}`,
      type: 'veriknot',
      source: e.from,
      sourceHandle: port,
      target: e.to,
      data: {
        source_port: port,
        isRunning: callbacks.runningNodeId
          ? callbacks.runningNodeId === e.from
          : Boolean(callbacks.running),
        readOnly: callbacks.readOnly,
        onInsertBetween: callbacks.onInsertBetween,
        onDeleteEdge: callbacks.onDeleteEdge,
      },
    };
  });

  return { nodes, edges };
}

export function graphToFlowSpec(
  baseSpec: FlowSpec,
  nodes: VeriKnotFlowNode[],
  edges: VeriKnotFlowEdge[]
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
    source_port: String(e.sourceHandle ?? e.data?.source_port ?? 'pass'),
    to: e.target,
  }));

  return {
    ...baseSpec,
    nodes: updatedNodes,
    edges: updatedEdges,
  };
}
