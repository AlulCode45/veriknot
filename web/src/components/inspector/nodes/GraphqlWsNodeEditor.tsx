import { useEffect, useState } from 'react';
import { AlertCircle, Plus, Trash2 } from 'lucide-react';
import { TemplateInput } from '../TemplateInput';
import type { NodeEditorProps } from './types';

export function GraphqlNodeEditor({ node, flowVars, updateConfig }: NodeEditorProps) {
  const [gqlVarsDraft, setGqlVarsDraft] = useState('');
  const [gqlVarsError, setGqlVarsError] = useState<string | null>(null);

  useEffect(() => {
    if (node.config?.variables !== undefined) {
      setGqlVarsDraft(JSON.stringify(node.config.variables, null, 2));
    } else {
      setGqlVarsDraft('');
    }
    setGqlVarsError(null);
  }, [node.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const headersObj =
    node.config?.headers && typeof node.config.headers === 'object'
      ? (node.config.headers as Record<string, string>)
      : {};
  const headerEntries = Object.entries(headersObj);

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          Endpoint URL
        </span>
        <TemplateInput
          value={String(node.config?.url ?? '')}
          onChange={(val) => updateConfig({ url: val })}
          flowVars={flowVars}
          placeholder="https://api.example.com/graphql"
          ariaLabel="GraphQL endpoint URL"
        />
      </div>

      <label className="block space-y-1.5">
        <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          Operation name (optional)
        </span>
        <input
          type="text"
          value={String(node.config?.operation_name ?? '')}
          onChange={(e) => updateConfig({ operation_name: e.target.value || undefined })}
          placeholder="HealthCheck"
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

      <label className="block space-y-1.5">
        <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          Query / Mutation
        </span>
        <textarea
          rows={5}
          value={String(node.config?.query ?? '')}
          onChange={(e) => updateConfig({ query: e.target.value })}
          spellCheck={false}
          placeholder="query Health { __typename }"
          aria-label="GraphQL query"
          className="vk-mono w-full border p-2 text-[12px]"
          style={{
            background: 'var(--surface-2)',
            borderColor: 'var(--border)',
            color: 'var(--text)',
            borderRadius: 'var(--radius-control)',
          }}
        />
      </label>

      <div className="space-y-1.5">
        <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          Variables (JSON)
        </span>
        <textarea
          rows={3}
          value={gqlVarsDraft}
          onChange={(e) => {
            const val = e.target.value;
            setGqlVarsDraft(val);
            if (!val.trim()) {
              setGqlVarsError(null);
              updateConfig({ variables: undefined });
              return;
            }
            try {
              const parsed = JSON.parse(val);
              setGqlVarsError(null);
              updateConfig({ variables: parsed });
            } catch (err) {
              setGqlVarsError(err instanceof Error ? err.message : 'Invalid JSON');
            }
          }}
          spellCheck={false}
          placeholder='{"limit": 10}'
          aria-label="GraphQL variables JSON"
          className="vk-mono w-full border p-2 text-[12px]"
          style={{
            background: 'var(--surface-2)',
            borderColor: gqlVarsError ? 'var(--fail)' : 'var(--border)',
            color: 'var(--text)',
            borderRadius: 'var(--radius-control)',
          }}
        />
        {gqlVarsError && (
          <div className="flex items-center gap-1 text-[11px]" style={{ color: 'var(--fail-strong)' }}>
            <AlertCircle className="h-3.5 w-3.5" />
            {gqlVarsError}
          </div>
        )}
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
            Headers · {headerEntries.length}
          </span>
          <button
            type="button"
            onClick={() =>
              updateConfig({
                headers: { ...headersObj, [`X-Header-${headerEntries.length + 1}`]: '' },
              })
            }
            className="inline-flex items-center gap-1 px-2 py-1 text-[12px] font-medium"
            style={{
              background: 'var(--surface-2)',
              color: 'var(--text)',
              borderRadius: 'var(--radius-chip)',
            }}
          >
            <Plus className="h-3.5 w-3.5" /> Add
          </button>
        </div>
        {headerEntries.map(([k, v], idx) => (
          <div key={`${k}-${idx}`} className="flex items-center gap-1.5">
            <input
              type="text"
              value={k}
              onChange={(e) => {
                const next = { ...headersObj };
                const existing = next[k];
                delete next[k];
                next[e.target.value] = existing;
                updateConfig({ headers: next });
              }}
              className="w-2/5 border px-2 font-mono text-[12px]"
              style={{
                height: 'var(--control-h-sm)',
                background: 'var(--surface-2)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
                borderRadius: 'var(--radius-control)',
              }}
            />
            <input
              type="text"
              value={v}
              onChange={(e) => updateConfig({ headers: { ...headersObj, [k]: e.target.value } })}
              className="flex-1 border px-2 font-mono text-[12px]"
              style={{
                height: 'var(--control-h-sm)',
                background: 'var(--surface-2)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
                borderRadius: 'var(--radius-control)',
              }}
            />
            <button
              type="button"
              onClick={() => {
                const next = { ...headersObj };
                delete next[k];
                updateConfig({ headers: next });
              }}
              aria-label={`Delete header ${k}`}
              className="inline-flex h-8 w-8 items-center justify-center"
              style={{ color: 'var(--text-muted)' }}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>

      <label className="flex items-center justify-between text-[12px]">
        <span style={{ color: 'var(--text)' }}>Fail when GraphQL errors array is non-empty</span>
        <input
          type="checkbox"
          checked={node.config?.fail_on_graphql_errors !== false}
          onChange={(e) => updateConfig({ fail_on_graphql_errors: e.target.checked })}
        />
      </label>

      <label className="block space-y-1.5">
        <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          Timeout (ms)
        </span>
        <input
          type="number"
          min={100}
          value={Number(node.config?.timeout_ms ?? 15000)}
          onChange={(e) => updateConfig({ timeout_ms: Number(e.target.value) || 15000 })}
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

export function WsNodeEditor({ node, flowVars, updateConfig }: NodeEditorProps) {
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          WebSocket URL
        </span>
        <TemplateInput
          value={String(node.config?.url ?? '')}
          onChange={(val) => updateConfig({ url: val })}
          flowVars={flowVars}
          placeholder="wss://echo.example.com/ws"
          ariaLabel="WebSocket URL"
        />
      </div>

      <label className="block space-y-1.5">
        <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          Messages to send (one per line)
        </span>
        <textarea
          rows={3}
          value={
            Array.isArray(node.config?.send_messages)
              ? (node.config.send_messages as string[]).join('\n')
              : ''
          }
          onChange={(e) =>
            updateConfig({
              send_messages: e.target.value.split('\n').filter((line) => line.length > 0),
            })
          }
          spellCheck={false}
          placeholder='{"type":"ping"}'
          aria-label="WebSocket messages to send"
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
          Expected messages count
        </span>
        <input
          type="number"
          min={0}
          value={Number(node.config?.expect_messages ?? 1)}
          onChange={(e) =>
            updateConfig({ expect_messages: Math.max(0, Number(e.target.value) || 0) })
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

      <label className="block space-y-1.5">
        <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          Timeout (ms)
        </span>
        <input
          type="number"
          min={100}
          value={Number(node.config?.timeout_ms ?? 10000)}
          onChange={(e) => updateConfig({ timeout_ms: Number(e.target.value) || 10000 })}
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
