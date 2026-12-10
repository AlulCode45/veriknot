import type { EdgeSpec, FlowSpec, NodeSpec } from '../types';

export const NODE_WIDTH = 264;
export const NODE_EST_HEIGHT = 104;
export const H_GAP = 120;
export const V_GAP = 48;
export const GRID_SNAP = 16;

function snap(v: number): number {
  return Math.round(v / GRID_SNAP) * GRID_SNAP;
}

/** Preflight check: returns true if adding `source -> target` creates a self-loop or cycle. */
export function wouldCreateCycle(
  edges: EdgeSpec[],
  source: string,
  target: string
): boolean {
  if (source === target) return true;
  const adj = new Map<string, string[]>();
  for (const e of edges) {
    const list = adj.get(e.from) ?? [];
    list.push(e.to);
    adj.set(e.from, list);
  }
  const visited = new Set<string>();
  const stack = [target];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (cur === source) return true;
    if (visited.has(cur)) continue;
    visited.add(cur);
    for (const next of adj.get(cur) ?? []) {
      stack.push(next);
    }
  }
  return false;
}

/**
 * Deterministic left-to-right topological layout.
 * Horizontal gap 120px, vertical gap 48px, vertically centered across ranks, snapped to 16px grid.
 */
export function autoLayoutSpec(spec: FlowSpec): FlowSpec {
  if (spec.nodes.length === 0) return spec;

  const incoming = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  for (const n of spec.nodes) {
    incoming.set(n.id, 0);
    outgoing.set(n.id, []);
  }
  for (const e of spec.edges) {
    if (!incoming.has(e.to) || !outgoing.has(e.from)) continue;
    incoming.set(e.to, (incoming.get(e.to) ?? 0) + 1);
    outgoing.get(e.from)!.push(e.to);
  }

  const rank = new Map<string, number>();
  const queue: string[] = [];
  for (const n of spec.nodes) {
    if ((incoming.get(n.id) ?? 0) === 0) {
      rank.set(n.id, 0);
      queue.push(n.id);
    }
  }

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const curRank = rank.get(cur) ?? 0;
    for (const next of outgoing.get(cur) ?? []) {
      const nextRank = Math.max(rank.get(next) ?? 0, curRank + 1);
      rank.set(next, nextRank);
      const deg = (incoming.get(next) ?? 1) - 1;
      incoming.set(next, deg);
      if (deg <= 0) queue.push(next);
    }
  }

  for (const n of spec.nodes) {
    if (!rank.has(n.id)) rank.set(n.id, 0);
  }

  const byRank = new Map<number, NodeSpec[]>();
  for (const n of spec.nodes) {
    const r = rank.get(n.id) ?? 0;
    const list = byRank.get(r) ?? [];
    list.push(n);
    byRank.set(r, list);
  }

  const centerY = 240;
  const positions = new Map<string, { x: number; y: number }>();

  for (const [r, group] of byRank.entries()) {
    const totalHeight = group.length * NODE_EST_HEIGHT + (group.length - 1) * V_GAP;
    const startY = centerY - totalHeight / 2;
    group.forEach((node, idx) => {
      positions.set(node.id, {
        x: snap(80 + r * (NODE_WIDTH + H_GAP)),
        y: snap(startY + idx * (NODE_EST_HEIGHT + V_GAP)),
      });
    });
  }

  return {
    ...spec,
    nodes: spec.nodes.map((n) => ({
      ...n,
      position: positions.get(n.id) ?? n.position,
    })),
  };
}
