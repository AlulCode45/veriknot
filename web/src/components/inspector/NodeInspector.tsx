import { useEffect, useState } from 'react';
import { AlertCircle, Plus, Trash2 } from 'lucide-react';
import type { AaaRole, AssertionRule, NodeSpec } from '../../types';

interface NodeInspectorProps {
  node: NodeSpec | null;
  onChange: (updated: NodeSpec) => void;
  onDelete: (nodeId: string) => void;
}

const ASSERTION_TYPES = [
  'status_code',
  'latency_ms',
  'jsonpath',
  'regex',
  'contains',
  'exact',
  'header',
];

export function NodeInspector({ node, onChange, onDelete }: NodeInspectorProps) {
  const [tab, setTab] = useState<'arrange' | 'act' | 'assert'>('act');
  const [bodyDraft, setBodyDraft] = useState('');
  const [jsonError, setJsonError] = useState<string | null>(null);

  useEffect(() => {
    if (!node) return;
    if (node.type === 'arrange') setTab('arrange');
    else if (node.type === 'assert') setTab('assert');
    else setTab('act');

    if (node.config?.body_json !== undefined) {
      setBodyDraft(JSON.stringify(node.config.body_json, null, 2));
    } else if (typeof node.config?.body_raw === 'string') {
      setBodyDraft(node.config.body_raw);
    } else {
      setBodyDraft('');
    }
    setJsonError(null);
  }, [node?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!node) {
    return (
      <div className="p-4 text-xs" style={{ color: 'var(--vk-text-muted)' }}>
        Select a node on the canvas to inspect or edit its Arrange, Act, and Assert settings.
      </div>
    );
  }

  const method = String(node.config?.method ?? 'GET');
  const url = String(node.config?.url ?? '');
  const timeoutMs = Number(node.config?.timeout_ms ?? 15000);
  const urlInvalid =
    node.type === 'http_act' &&
    url.trim().length > 0 &&
    !url.startsWith('http://') &&
    !url.startsWith('https://') &&
    !url.startsWith('{{');

  const updateConfig = (patch: Record<string, unknown>) => {
    onChange({ ...node, config: { ...node.config, ...patch } });
  };

  const handleBodyBlur = () => {
    const trimmed = bodyDraft.trim();
    if (!trimmed) {
      const next = { ...node.config };
      delete next.body_json;
      delete next.body_raw;
      setJsonError(null);
      onChange({ ...node, config: next });
      return;
    }
    try {
      const parsed = JSON.parse(trimmed);
      setJsonError(null);
      const next: Record<string, unknown> = { ...node.config, body_json: parsed };
      delete next.body_raw;
      onChange({ ...node, config: next });
    } catch (e) {
      setJsonError(String(e));
    }
  };

  const assertions = node.assertions ?? [];

  const updateAssertion = (idx: number, patch: Partial<AssertionRule>) => {
    const next = assertions.map((a, i) => (i === idx ? { ...a, ...patch } : a));
    onChange({ ...node, assertions: next });
  };

  const addAssertion = () => {
    onChange({
      ...node,
      assertions: [...assertions, { type: 'status_code', expect: 200 }],
    });
  };

  const removeAssertion = (idx: number) => {
    onChange({
      ...node,
      assertions: assertions.filter((_, i) => i !== idx),
    });
  };

  return (
    <div className="flex h-full flex-col text-xs">
      {/* Node Header */}
      <div
        className="flex items-center justify-between border-b px-3 py-2.5"
        style={{ borderColor: 'var(--vk-border)' }}
      >
        <div className="min-w-0">
          <div className="truncate font-mono text-xs font-semibold" style={{ color: 'var(--vk-text-primary)' }}>
            {node.id}
          </div>
          <div className="text-[11px]" style={{ color: 'var(--vk-text-muted)' }}>
            {node.type} &bull; {node.aaa_role ?? 'act'}
          </div>
        </div>
        <button
          type="button"
          onClick={() => onDelete(node.id)}
          aria-label={`Delete node ${node.id}`}
          className="border p-1.5 hover:opacity-80"
          style={{
            borderColor: 'var(--vk-border)',
            color: 'var(--vk-fail)',
            borderRadius: 'var(--vk-radius-sm)',
          }}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* AAA Tabs */}
      <div
        className="grid grid-cols-3 border-b text-[11px] font-medium"
        style={{ borderColor: 'var(--vk-border)', background: 'var(--vk-bg-elevated)' }}
      >
        {(['arrange', 'act', 'assert'] as const).map((t) => {
          const active = tab === t;
          return (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className="border-b-2 py-2 uppercase tracking-wider"
              style={{
                borderColor: active ? 'var(--vk-accent)' : 'transparent',
                color: active ? 'var(--vk-text-primary)' : 'var(--vk-text-muted)',
              }}
            >
              {t}
            </button>
          );
        })}
      </div>

      {/* Tab Body */}
      <div className="flex-1 space-y-3 overflow-y-auto p-3">
        {tab === 'arrange' && (
          <>
            <label className="block space-y-1">
              <span className="text-[11px]" style={{ color: 'var(--vk-text-secondary)' }}>
                Display Name
              </span>
              <input
                type="text"
                value={node.name ?? ''}
                onChange={(e) => onChange({ ...node, name: e.target.value })}
                placeholder={node.id}
                className="w-full border px-2 py-1.5 text-xs"
                style={{
                  background: 'var(--vk-bg-input)',
                  borderColor: 'var(--vk-border)',
                  borderRadius: 'var(--vk-radius-sm)',
                }}
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[11px]" style={{ color: 'var(--vk-text-secondary)' }}>
                AAA Role
              </span>
              <select
                value={node.aaa_role ?? 'act_assert'}
                onChange={(e) => onChange({ ...node, aaa_role: e.target.value as AaaRole })}
                className="w-full border px-2 py-1.5 font-mono text-xs"
                style={{
                  background: 'var(--vk-bg-input)',
                  borderColor: 'var(--vk-border)',
                  borderRadius: 'var(--vk-radius-sm)',
                }}
              >
                <option value="arrange">arrange</option>
                <option value="act">act</option>
                <option value="assert">assert</option>
                <option value="arrange_act">arrange_act</option>
                <option value="act_assert">act_assert</option>
              </select>
            </label>

            {node.type === 'arrange' && (
              <label className="block space-y-1">
                <span className="text-[11px]" style={{ color: 'var(--vk-text-secondary)' }}>
                  Variables (JSON)
                </span>
                <textarea
                  rows={5}
                  value={JSON.stringify(node.config?.vars ?? {}, null, 2)}
                  onChange={(e) => {
                    try {
                      updateConfig({ vars: JSON.parse(e.target.value) });
                      setJsonError(null);
                    } catch (err) {
                      setJsonError(String(err));
                    }
                  }}
                  spellCheck={false}
                  className="vk-mono w-full border p-2 text-[11px]"
                  style={{
                    background: 'var(--vk-bg-input)',
                    borderColor: 'var(--vk-border)',
                    borderRadius: 'var(--vk-radius-sm)',
                  }}
                />
              </label>
            )}
          </>
        )}

        {tab === 'act' && node.type === 'http_act' && (
          <>
            <div className="grid grid-cols-3 gap-2">
              <label className="col-span-1 space-y-1">
                <span className="text-[11px]" style={{ color: 'var(--vk-text-secondary)' }}>
                  Method
                </span>
                <select
                  value={method}
                  onChange={(e) => updateConfig({ method: e.target.value })}
                  className="w-full border px-2 py-1.5 font-mono text-xs"
                  style={{
                    background: 'var(--vk-bg-input)',
                    borderColor: 'var(--vk-border)',
                    borderRadius: 'var(--vk-radius-sm)',
                  }}
                >
                  {['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>

              <label className="col-span-2 space-y-1">
                <span className="text-[11px]" style={{ color: 'var(--vk-text-secondary)' }}>
                  Timeout (ms)
                </span>
                <input
                  type="number"
                  min={100}
                  step={100}
                  value={timeoutMs}
                  onChange={(e) => updateConfig({ timeout_ms: Number(e.target.value) || 15000 })}
                  className="w-full border px-2 py-1.5 font-mono text-xs tabular-nums"
                  style={{
                    background: 'var(--vk-bg-input)',
                    borderColor: 'var(--vk-border)',
                    borderRadius: 'var(--vk-radius-sm)',
                  }}
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-[11px]" style={{ color: 'var(--vk-text-secondary)' }}>
                Endpoint URL
              </span>
              <input
                type="text"
                value={url}
                onChange={(e) => updateConfig({ url: e.target.value })}
                placeholder="https://api.example.com/health"
                className="w-full border px-2 py-1.5 font-mono text-xs"
                style={{
                  background: 'var(--vk-bg-input)',
                  borderColor: urlInvalid ? 'var(--vk-fail)' : 'var(--vk-border)',
                  borderRadius: 'var(--vk-radius-sm)',
                }}
              />
              {urlInvalid && (
                <div className="flex items-center gap-1 text-[11px]" style={{ color: 'var(--vk-fail)' }}>
                  <AlertCircle className="h-3 w-3" />
                  <span>URL must start with http://, https://, or &#123;&#123;var&#125;&#125;</span>
                </div>
              )}
            </label>

            <label className="block space-y-1">
              <span className="text-[11px]" style={{ color: 'var(--vk-text-secondary)' }}>
                JSON Body (optional)
              </span>
              <textarea
                rows={5}
                value={bodyDraft}
                onChange={(e) => setBodyDraft(e.target.value)}
                onBlur={handleBodyBlur}
                placeholder='{"email": "{{env.TEST_EMAIL}}"}'
                spellCheck={false}
                className="vk-mono w-full border p-2 text-[11px]"
                style={{
                  background: 'var(--vk-bg-input)',
                  borderColor: jsonError ? 'var(--vk-fail)' : 'var(--vk-border)',
                  borderRadius: 'var(--vk-radius-sm)',
                }}
              />
              {jsonError && (
                <div className="text-[11px]" style={{ color: 'var(--vk-fail)' }}>
                  Invalid JSON: {jsonError}
                </div>
              )}
            </label>
          </>
        )}

        {tab === 'act' && node.type !== 'http_act' && (
          <div className="text-[11px]" style={{ color: 'var(--vk-text-muted)' }}>
            Node type <code className="font-mono">{node.type}</code> has no HTTP transport settings. Use the Arrange or Assert tab.
          </div>
        )}

        {tab === 'assert' && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase" style={{ color: 'var(--vk-text-secondary)' }}>
                Rules ({assertions.length})
              </span>
              <button
                type="button"
                onClick={addAssertion}
                className="inline-flex items-center gap-1 border px-2 py-1 text-[11px] font-medium"
                style={{
                  borderColor: 'var(--vk-border)',
                  background: 'var(--vk-bg-elevated)',
                  borderRadius: 'var(--vk-radius-sm)',
                }}
              >
                <Plus className="h-3 w-3" /> Add Rule
              </button>
            </div>

            {assertions.map((rule, idx) => {
              let regexErr: string | null = null;
              if (rule.type === 'regex' && rule.pattern) {
                try {
                  new RegExp(rule.pattern);
                } catch (e) {
                  regexErr = String(e);
                }
              }
              return (
                <div
                  key={idx}
                  className="space-y-1.5 border p-2"
                  style={{
                    borderColor: regexErr ? 'var(--vk-fail)' : 'var(--vk-border)',
                    background: 'var(--vk-bg-input)',
                    borderRadius: 'var(--vk-radius-sm)',
                  }}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <select
                      value={rule.type}
                      onChange={(e) => updateAssertion(idx, { type: e.target.value })}
                      className="border px-1.5 py-1 font-mono text-[11px]"
                      style={{
                        background: 'var(--vk-bg-panel)',
                        borderColor: 'var(--vk-border)',
                        borderRadius: 'var(--vk-radius-sm)',
                      }}
                    >
                      {ASSERTION_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => removeAssertion(idx)}
                      aria-label={`Remove assertion ${idx + 1}`}
                      className="p-1 hover:opacity-80"
                      style={{ color: 'var(--vk-text-muted)' }}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>

                  {rule.type === 'jsonpath' && (
                    <input
                      type="text"
                      value={rule.expr ?? ''}
                      onChange={(e) => updateAssertion(idx, { expr: e.target.value })}
                      placeholder="$.data.id"
                      className="w-full border px-2 py-1 font-mono text-[11px]"
                      style={{
                        background: 'var(--vk-bg-panel)',
                        borderColor: 'var(--vk-border)',
                        borderRadius: 'var(--vk-radius-sm)',
                      }}
                    />
                  )}

                  {rule.type === 'regex' ? (
                    <input
                      type="text"
                      value={rule.pattern ?? ''}
                      onChange={(e) => updateAssertion(idx, { pattern: e.target.value })}
                      placeholder='"status"\s*:\s*"ok"'
                      className="w-full border px-2 py-1 font-mono text-[11px]"
                      style={{
                        background: 'var(--vk-bg-panel)',
                        borderColor: 'var(--vk-border)',
                        borderRadius: 'var(--vk-radius-sm)',
                      }}
                    />
                  ) : (
                    <input
                      type="text"
                      value={rule.expect !== undefined ? String(rule.expect) : ''}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const num = Number(raw);
                        updateAssertion(idx, {
                          expect: raw !== '' && !Number.isNaN(num) && (rule.type === 'status_code' || rule.type === 'latency_ms') ? num : raw,
                        });
                      }}
                      placeholder="Expected value"
                      className="w-full border px-2 py-1 font-mono text-[11px]"
                      style={{
                        background: 'var(--vk-bg-panel)',
                        borderColor: 'var(--vk-border)',
                        borderRadius: 'var(--vk-radius-sm)',
                      }}
                    />
                  )}

                  {regexErr && (
                    <div className="text-[10px]" style={{ color: 'var(--vk-fail)' }}>
                      {regexErr}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
