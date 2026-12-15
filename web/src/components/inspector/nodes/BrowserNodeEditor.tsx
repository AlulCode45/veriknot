import { Plus, Trash2 } from 'lucide-react';
import { CustomSelect } from '../../ui/CustomSelect';
import { TemplateInput } from '../TemplateInput';
import { type NodeEditorProps, updateStepAtIndex } from './types';

export function BrowserNodeEditor({ node, flowVars, updateConfig }: NodeEditorProps) {
  const steps = Array.isArray(node.config?.steps)
    ? (node.config.steps as Array<Record<string, unknown>>)
    : [];

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          Start URL
        </span>
        <TemplateInput
          value={String(node.config?.url ?? '')}
          onChange={(val) => updateConfig({ url: val || undefined })}
          flowVars={flowVars}
          placeholder="https://example.com"
          ariaLabel="Browser start URL"
        />
      </div>

      <div className="space-y-1.5">
        <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          Remote CDP URL (optional)
        </span>
        <TemplateInput
          value={String(node.config?.cdp_url ?? '')}
          onChange={(val) => updateConfig({ cdp_url: val || undefined })}
          flowVars={flowVars}
          placeholder="Leave blank to launch local Chromium"
          ariaLabel="Remote CDP WebSocket or HTTP URL"
        />
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1.5">
          <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
            Screenshot
          </span>
          <CustomSelect
            value={String(node.config?.screenshot ?? 'on_failure')}
            onChange={(val) => updateConfig({ screenshot: val })}
            ariaLabel="Screenshot capture mode"
            options={[
              { value: 'on_failure', label: 'On failure' },
              { value: 'always', label: 'Always' },
              { value: 'never', label: 'Never' },
            ]}
          />
        </div>

        <label className="block space-y-1.5">
          <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
            Timeout (ms)
          </span>
          <input
            type="number"
            min={500}
            value={Number(node.config?.timeout_ms ?? 30000)}
            onChange={(e) => updateConfig({ timeout_ms: Number(e.target.value) || 30000 })}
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

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
            Browser steps
          </span>
          <button
            type="button"
            onClick={() =>
              updateConfig({
                steps: [...steps, { action: 'assert_text', selector: 'h1', contains: '' }],
              })
            }
            className="inline-flex items-center gap-1 px-2 py-1 text-[12px] font-medium"
            style={{
              background: 'var(--surface-2)',
              color: 'var(--text)',
              borderRadius: 'var(--radius-chip)',
            }}
          >
            <Plus className="h-3.5 w-3.5" /> Add step
          </button>
        </div>

        {steps.map((step, idx, allSteps) => {
          const action = String(step.action ?? 'wait_for');
          const updateStep = (patch: Record<string, unknown>) =>
            updateStepAtIndex(allSteps, idx, patch, updateConfig);

          return (
            <div
              key={idx}
              className="space-y-2 border p-2.5"
              style={{
                background: 'var(--surface-2)',
                borderColor: 'var(--border)',
                borderRadius: 'var(--radius-control)',
              }}
            >
              <div className="flex items-center gap-1.5">
                <div className="flex-1">
                  <CustomSelect
                    value={action}
                    onChange={(val) => updateStep({ action: val })}
                    ariaLabel={`Step ${idx + 1} action`}
                    options={[
                      { value: 'goto', label: 'Navigate (goto)' },
                      { value: 'wait_for', label: 'Wait for selector' },
                      { value: 'click', label: 'Click element' },
                      { value: 'fill', label: 'Fill input' },
                      { value: 'assert_text', label: 'Assert text' },
                      { value: 'eval', label: 'Evaluate JS' },
                    ]}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => updateConfig({ steps: allSteps.filter((_, i) => i !== idx) })}
                  aria-label={`Delete step ${idx + 1}`}
                  className="inline-flex h-8 w-8 items-center justify-center"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>

              {action === 'goto' && (
                <input
                  type="text"
                  value={String(step.url ?? '')}
                  onChange={(e) => updateStep({ url: e.target.value })}
                  placeholder="https://example.com/login"
                  className="w-full border px-2 font-mono text-[12px]"
                  style={{
                    height: 'var(--control-h-sm)',
                    background: 'var(--surface-1)',
                    borderColor: 'var(--border)',
                    color: 'var(--text)',
                    borderRadius: 'var(--radius-control)',
                  }}
                />
              )}

              {['wait_for', 'click', 'fill', 'assert_text'].includes(action) && (
                <input
                  type="text"
                  value={String(step.selector ?? '')}
                  onChange={(e) => updateStep({ selector: e.target.value })}
                  placeholder="CSS selector (e.g. h1, input[name=email])"
                  className="w-full border px-2 font-mono text-[12px]"
                  style={{
                    height: 'var(--control-h-sm)',
                    background: 'var(--surface-1)',
                    borderColor: 'var(--border)',
                    color: 'var(--text)',
                    borderRadius: 'var(--radius-control)',
                  }}
                />
              )}

              {action === 'fill' && (
                <input
                  type="text"
                  value={String(step.value ?? '')}
                  onChange={(e) => updateStep({ value: e.target.value })}
                  placeholder="Value to type (supports {{vars.*}})"
                  className="w-full border px-2 font-mono text-[12px]"
                  style={{
                    height: 'var(--control-h-sm)',
                    background: 'var(--surface-1)',
                    borderColor: 'var(--border)',
                    color: 'var(--text)',
                    borderRadius: 'var(--radius-control)',
                  }}
                />
              )}

              {action === 'assert_text' && (
                <input
                  type="text"
                  value={String(step.contains ?? '')}
                  onChange={(e) => updateStep({ contains: e.target.value })}
                  placeholder="Expected text substring"
                  className="w-full border px-2 font-mono text-[12px]"
                  style={{
                    height: 'var(--control-h-sm)',
                    background: 'var(--surface-1)',
                    borderColor: 'var(--border)',
                    color: 'var(--text)',
                    borderRadius: 'var(--radius-control)',
                  }}
                />
              )}

              {action === 'eval' && (
                <input
                  type="text"
                  value={String(step.script ?? '')}
                  onChange={(e) => updateStep({ script: e.target.value })}
                  placeholder="window.location.pathname"
                  className="w-full border px-2 font-mono text-[12px]"
                  style={{
                    height: 'var(--control-h-sm)',
                    background: 'var(--surface-1)',
                    borderColor: 'var(--border)',
                    color: 'var(--text)',
                    borderRadius: 'var(--radius-control)',
                  }}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
