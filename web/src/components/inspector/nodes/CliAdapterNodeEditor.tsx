import { CustomSelect } from '../../ui/CustomSelect';
import { TemplateInput } from '../TemplateInput';
import type { NodeEditorProps } from './types';

export function CliNodeEditor({ node, flowVars, updateConfig }: NodeEditorProps) {
  return (
    <div className="space-y-3">
      <label className="block space-y-1.5">
        <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          Command
        </span>
        <TemplateInput
          value={String(node.config?.command ?? '')}
          onChange={(val) => updateConfig({ command: val })}
          flowVars={flowVars}
          placeholder="echo"
          ariaLabel="CLI command"
        />
      </label>

      <label className="block space-y-1.5">
        <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          Arguments (one per line)
        </span>
        <textarea
          rows={3}
          value={
            Array.isArray(node.config?.args) ? (node.config.args as string[]).join('\n') : ''
          }
          onChange={(e) =>
            updateConfig({
              args: e.target.value.split('\n').filter((line) => line.length > 0),
            })
          }
          spellCheck={false}
          placeholder='{"status":"ok"}'
          aria-label="CLI arguments"
          className="vk-mono w-full border p-2 text-[12px]"
          style={{
            background: 'var(--surface-2)',
            borderColor: 'var(--border)',
            color: 'var(--text)',
            borderRadius: 'var(--radius-control)',
          }}
        />
      </label>

      <label className="block space-y-1.5">
        <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          Working directory (optional)
        </span>
        <input
          type="text"
          value={String(node.config?.cwd ?? '')}
          onChange={(e) => updateConfig({ cwd: e.target.value || undefined })}
          placeholder="/app"
          className="w-full border px-2.5 font-mono text-[12px]"
          style={{
            height: 'var(--control-h)',
            background: 'var(--surface-2)',
            borderColor: 'var(--border)',
            color: 'var(--text)',
            borderRadius: 'var(--radius-control)',
          }}
        />
      </label>

      <label className="flex items-center justify-between text-[12px]">
        <span style={{ color: 'var(--text)' }}>Run inside shell (sh -c / cmd /C)</span>
        <input
          type="checkbox"
          checked={Boolean(node.config?.shell)}
          onChange={(e) => updateConfig({ shell: e.target.checked })}
        />
      </label>
    </div>
  );
}

export function AdapterNodeEditor({ node, flowVars, updateConfig }: NodeEditorProps) {
  const framework = String(node.config?.framework ?? 'pytest');

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          Framework
        </span>
        <CustomSelect
          value={framework}
          onChange={(val) => updateConfig({ framework: val })}
          ariaLabel="Test adapter framework"
          options={[
            { value: 'pytest', label: 'Pytest (JUnit XML)' },
            { value: 'jest', label: 'Jest (JSON)' },
            { value: 'vitest', label: 'Vitest (JSON)' },
            { value: 'pest', label: 'Pest PHP (JUnit XML)' },
            { value: 'go_test', label: 'Go test (NDJSON)' },
            { value: 'junit', label: 'Generic JUnit XML' },
          ]}
        />
      </div>

      <label className="block space-y-1.5">
        <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          Command override (optional)
        </span>
        <TemplateInput
          value={String(node.config?.command ?? '')}
          onChange={(val) => updateConfig({ command: val || undefined })}
          flowVars={flowVars}
          placeholder="Leave blank for framework default"
          ariaLabel="Adapter command override"
        />
      </label>

      <label className="block space-y-1.5">
        <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          Arguments (one per line)
        </span>
        <textarea
          rows={3}
          value={
            Array.isArray(node.config?.args) ? (node.config.args as string[]).join('\n') : ''
          }
          onChange={(e) =>
            updateConfig({
              args: e.target.value.split('\n').filter((line) => line.length > 0),
            })
          }
          spellCheck={false}
          placeholder="tests/api"
          aria-label="Adapter arguments"
          className="vk-mono w-full border p-2 text-[12px]"
          style={{
            background: 'var(--surface-2)',
            borderColor: 'var(--border)',
            color: 'var(--text)',
            borderRadius: 'var(--radius-control)',
          }}
        />
      </label>

      <label className="block space-y-1.5">
        <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          Working directory (optional)
        </span>
        <input
          type="text"
          value={String(node.config?.cwd ?? '')}
          onChange={(e) => updateConfig({ cwd: e.target.value || undefined })}
          placeholder="/app"
          className="w-full border px-2.5 font-mono text-[12px]"
          style={{
            height: 'var(--control-h)',
            background: 'var(--surface-2)',
            borderColor: 'var(--border)',
            color: 'var(--text)',
            borderRadius: 'var(--radius-control)',
          }}
        />
      </label>

      {['pytest', 'pest', 'junit'].includes(framework) && (
        <label className="block space-y-1.5">
          <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
            Report path (optional)
          </span>
          <input
            type="text"
            value={String(node.config?.report_path ?? '')}
            onChange={(e) => updateConfig({ report_path: e.target.value || undefined })}
            placeholder="Auto temp file when empty"
            className="w-full border px-2.5 font-mono text-[12px]"
            style={{
              height: 'var(--control-h)',
              background: 'var(--surface-2)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
              borderRadius: 'var(--radius-control)',
            }}
          />
        </label>
      )}

      <label className="block space-y-1.5">
        <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          Timeout (ms)
        </span>
        <input
          type="number"
          min={100}
          value={Number(node.config?.timeout_ms ?? 60000)}
          onChange={(e) => updateConfig({ timeout_ms: Number(e.target.value) || 60000 })}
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
