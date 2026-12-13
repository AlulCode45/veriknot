import { TemplateInput } from '../TemplateInput';
import type { NodeEditorProps } from './types';

export function DelayNodeEditor({ node, updateConfig }: NodeEditorProps) {
  return (
    <div className="space-y-3">
      <label className="block space-y-1.5">
        <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          Delay duration (ms, max 300,000)
        </span>
        <input
          type="number"
          min={0}
          max={300000}
          step={100}
          value={Number(node.config?.duration_ms ?? 1000)}
          onChange={(e) =>
            updateConfig({
              duration_ms: Math.min(300000, Math.max(0, Number(e.target.value) || 0)),
            })
          }
          className="w-full border px-2.5 font-mono text-[12px] tabular-nums"
          style={{
            height: 'var(--control-h)',
            background: 'var(--surface-2)',
            borderColor: 'var(--border)',
            color: 'var(--text)',
            borderRadius: 'var(--radius-control)',
          }}
        />
      </label>
    </div>
  );
}

export function SubflowNodeEditor({ node, flowVars, updateConfig }: NodeEditorProps) {
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          Target Flow ID
        </span>
        <TemplateInput
          value={String(node.config?.flow_id ?? '')}
          onChange={(val) => updateConfig({ flow_id: val })}
          flowVars={flowVars}
          placeholder="auth-chain"
          ariaLabel="Target subflow ID"
        />
        <p className="text-[11px]" style={{ color: 'var(--text-faint)' }}>
          Runs the referenced flow (up to depth 5, cycle-checked) and exposes its extracted values as{' '}
          <code className="font-mono">{`{{nodes.${node.id}.extract.<key>}}`}</code>.
        </p>
      </div>
      <label className="block space-y-1.5">
        <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          Override vars (JSON object)
        </span>
        <textarea
          rows={4}
          value={JSON.stringify(node.config?.vars ?? {}, null, 2)}
          onChange={(e) => {
            try {
              const parsed = JSON.parse(e.target.value);
              if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                updateConfig({ vars: parsed });
              }
            } catch {
              // ignore partial JSON while typing
            }
          }}
          className="w-full border p-2.5 font-mono text-[12px]"
          style={{
            background: 'var(--surface-2)',
            borderColor: 'var(--border)',
            color: 'var(--text)',
            borderRadius: 'var(--radius-control)',
          }}
        />
      </label>
    </div>
  );
}
