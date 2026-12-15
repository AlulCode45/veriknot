import type { NodeSpec } from '../../../types';

export interface NodeEditorProps {
  node: NodeSpec;
  flowVars: Record<string, string>;
  updateConfig: (patch: Record<string, unknown>) => void;
}

export function updateStepAtIndex(
  steps: Array<Record<string, unknown>>,
  idx: number,
  patch: Record<string, unknown>,
  updateConfig: (patch: Record<string, unknown>) => void
) {
  const next = steps.map((s, i) => (i === idx ? { ...s, ...patch } : s));
  updateConfig({ steps: next });
}
