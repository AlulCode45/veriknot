import { useEffect, useRef, useState } from 'react';
import { Maximize2, Plus, Trash2, X } from 'lucide-react';
import { ASSERTION_META, getNodeMeta, getNodeTypeLabel } from '../../lib/nodeMeta';
import type { AaaRole, AssertionRule, NodeExecutionResult, NodeSpec } from '../../types';
import { StatusGlyph, StepGlyph } from '../ui/VeriKnotGlyphs';
import { CustomSelect } from '../ui/CustomSelect';
import { AssertionCard } from './AssertionCard';
import { interpolatePreview, TemplateInput } from './TemplateInput';

interface NodeInspectorProps {
  node: NodeSpec;
  flowVars: Record<string, string>;
  runResult?: NodeExecutionResult;
  onChange: (updated: NodeSpec) => void;
  onExpand?: () => void;
  onClose?: () => void;
}

const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'];
const URL_TEMPLATE_TOKEN = /\{\{\s*[a-zA-Z0-9_.-]+\s*\}\}/g;

function isValidHttpEndpoint(value: string, flowVars: Record<string, string>): boolean {
  const raw = value.trim();
  if (!raw) return false;

  const resolved = interpolatePreview(raw, flowVars) ?? raw;
  const templateAtStart = /^\{\{\s*[a-zA-Z0-9_.-]+\s*\}\}/.test(resolved);
  const sanitized = resolved.replace(URL_TEMPLATE_TOKEN, 'placeholder');
  const withoutTokens = resolved.replace(URL_TEMPLATE_TOKEN, '');
  if (withoutTokens.includes('{{') || withoutTokens.includes('}}')) return false;

  try {
    const parsed = new URL(templateAtStart ? `https://${sanitized}` : sanitized);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

function countBodyItems(body: string, mode: 'json' | 'text'): number {
  const raw = body.trim();
  if (!raw) return 0;
  if (mode === 'text') return 1;

  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.length;
    if (parsed && typeof parsed === 'object') return Object.keys(parsed).length;
    return 1;
  } catch {
    return 1;
  }
}

export function NodeInspector({
  node,
  flowVars,
  runResult,
  onChange,
  onExpand,
  onClose,
}: NodeInspectorProps) {
  const meta = getNodeMeta(node);

  const [tab, setTab] = useState<'arrange' | 'request' | 'assert' | 'settings'>(
    node.type === 'arrange' ? 'arrange' : node.type === 'assert' ? 'assert' : 'request'
  );
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState(node.name || node.id);
  const [bodyMode, setBodyMode] = useState<'json' | 'text'>(
    typeof node.config?.body_raw === 'string' ? 'text' : 'json'
  );
  const [bodyDraft, setBodyDraft] = useState('');
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [gqlVarsDraft, setGqlVarsDraft] = useState('');
  const [gqlVarsError, setGqlVarsError] = useState<string | null>(null);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const addMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setNameDraft(node.name || node.id);
    if (node.type === 'arrange') setTab('arrange');
    else if (node.type === 'assert') setTab('assert');
    else setTab('request');

    if (node.config?.body_json !== undefined) {
      setBodyMode('json');
      setBodyDraft(JSON.stringify(node.config.body_json, null, 2));
    } else if (typeof node.config?.body_raw === 'string') {
      setBodyMode('text');
      setBodyDraft(node.config.body_raw);
    } else {
      setBodyMode('json');
      setBodyDraft('');
    }
    setJsonError(null);
    if (node.config?.variables !== undefined) {
      setGqlVarsDraft(JSON.stringify(node.config.variables, null, 2));
    } else {
      setGqlVarsDraft('');
    }
    setGqlVarsError(null);
  }, [node.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!addMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (addMenuRef.current && !addMenuRef.current.contains(e.target as Node)) {
        setAddMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [addMenuOpen]);

  const updateConfig = (patch: Record<string, unknown>) => {
    onChange({ ...node, config: { ...node.config, ...patch } });
  };

  const commitName = () => {
    setRenaming(false);
    const trimmed = nameDraft.trim();
    if (trimmed) onChange({ ...node, name: trimmed });
    else setNameDraft(node.name || node.id);
  };

  const headersObj =
    node.config?.headers && typeof node.config.headers === 'object'
      ? (node.config.headers as Record<string, string>)
      : {};
  const headerEntries = Object.entries(headersObj);

  const updateHeader = (oldKey: string, newKey: string, newVal: string) => {
    const next: Record<string, string> = {};
    for (const [k, v] of headerEntries) {
      if (k === oldKey) {
        if (newKey.trim()) next[newKey] = newVal;
      } else {
        next[k] = v;
      }
    }
    updateConfig({ headers: next });
  };

  const addHeader = () => {
    updateConfig({ headers: { ...headersObj, [`X-Header-${headerEntries.length + 1}`]: '' } });
  };

  const removeHeader = (key: string) => {
    const next = { ...headersObj };
    delete next[key];
    updateConfig({ headers: next });
  };

  const handleBodyChange = (raw: string) => {
    setBodyDraft(raw);
    const trimmed = raw.trim();
    if (!trimmed) {
      const next: Record<string, unknown> = { ...node.config };
      delete next.body_json;
      delete next.body_raw;
      setJsonError(null);
      onChange({ ...node, config: next });
      return;
    }
    if (bodyMode === 'text') {
      const next: Record<string, unknown> = { ...node.config, body_raw: raw };
      delete next.body_json;
      setJsonError(null);
      onChange({ ...node, config: next });
      return;
    }
    try {
      const parsed = JSON.parse(trimmed);
      const next: Record<string, unknown> = { ...node.config, body_json: parsed };
      delete next.body_raw;
      setJsonError(null);
      onChange({ ...node, config: next });
    } catch (e) {
      setJsonError(e instanceof Error ? e.message : String(e));
    }
  };

  const assertions = node.assertions ?? [];

  const addAssertion = (kind: string) => {
    const info = ASSERTION_META[kind];
    const newRule: AssertionRule = {
      type: kind,
      operator: info?.defaultOperator,
      expect: info?.defaultExpect,
      pattern: kind === 'regex' ? '' : undefined,
      expr: kind === 'jsonpath' ? '$.data' : kind === 'rhai' ? 'status == 200' : undefined,
      target: kind === 'header' ? 'header.content-type' : undefined,
    };
    onChange({ ...node, assertions: [...assertions, newRule] });
    setAddMenuOpen(false);
  };

  const updateAssertion = (idx: number, patch: Partial<AssertionRule>) => {
    onChange({
      ...node,
      assertions: assertions.map((a, i) => (i === idx ? { ...a, ...patch } : a)),
    });
  };

  const moveAssertion = (idx: number, dir: -1 | 1) => {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= assertions.length) return;
    const copy = [...assertions];
    const [item] = copy.splice(idx, 1);
    copy.splice(targetIdx, 0, item);
    onChange({ ...node, assertions: copy });
  };

  const removeAssertion = (idx: number) => {
    onChange({ ...node, assertions: assertions.filter((_, i) => i !== idx) });
  };

  const method = String(node.config?.method ?? 'GET');
  const url = String(node.config?.url ?? '');
  const timeoutMs = Number(node.config?.timeout_ms ?? 15000);
  const urlInvalid = node.type === 'http_act' && !isValidHttpEndpoint(url, flowVars);
  const requestBodyCount = countBodyItems(bodyDraft, bodyMode);

  const varsObj =
    node.config?.vars && typeof node.config.vars === 'object'
      ? (node.config.vars as Record<string, string>)
      : {};
  const varEntries = Object.entries(varsObj);

  const tabs: { id: 'arrange' | 'request' | 'assert' | 'settings'; label: string; count?: number }[] =
    node.type === 'arrange'
      ? [
          { id: 'arrange', label: 'Arrange', count: varEntries.length || undefined },
          { id: 'settings', label: 'Settings' },
        ]
      : node.type === 'assert'
      ? [
          { id: 'assert', label: 'Assert', count: assertions.length || undefined },
          { id: 'settings', label: 'Settings' },
        ]
      : [
          {
            id: 'request',
            label:
              node.type === 'cli_act'
                ? 'Command'
                : node.type === 'adapter_act'
                  ? 'Adapter'
                  : node.type === 'graphql_act'
                    ? 'GraphQL'
                    : node.type === 'ws_act'
                      ? 'WebSocket'
                      : node.type === 'browser_act'
                        ? 'Browser'
                        : node.type === 'tcp_act'
                          ? 'TCP'
                          : node.type === 'dns_act'
                            ? 'DNS'
                            : node.type === 'tls_act'
                              ? 'TLS'
                              : node.type === 'delay'
                                ? 'Delay'
                                : node.type === 'subflow'
                                  ? 'Subflow'
                                  : 'Request',
          },
          { id: 'assert', label: 'Assert', count: assertions.length || undefined },
          { id: 'settings', label: 'Settings' },
        ];

  return (
    <div className="vk-node-inspector flex h-full flex-col">
      {/* Inspector Header */}
      <div
        className="vk-inspector-header flex items-center justify-between gap-2 border-b px-3.5 py-3"
        style={{ borderColor: 'var(--border)' }}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <div
            className="vk-inspector-icon flex h-8 w-8 shrink-0 items-center justify-center"
            style={{
              background:
                meta.group === 'Arrange'
                  ? 'var(--node-arrange-soft)'
                  : meta.group === 'Assert'
                    ? 'var(--node-assert-soft)'
                    : 'var(--node-request-soft)',
              color:
                meta.group === 'Arrange'
                  ? 'var(--node-arrange)'
                  : meta.group === 'Assert'
                    ? 'var(--node-assert)'
                    : 'var(--node-request)',
              borderRadius: 8,
            }}
          >
            <StepGlyph type={meta.type} className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            {renaming ? (
              <input
                autoFocus
                type="text"
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                onBlur={commitName}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitName();
                  if (e.key === 'Escape') {
                    setNameDraft(node.name || node.id);
                    setRenaming(false);
                  }
                }}
                aria-label="Step name"
                className="h-6 w-40 border px-1.5 text-[13px] font-semibold"
                style={{
                  background: 'var(--surface-2)',
                  borderColor: 'var(--accent)',
                  borderRadius: 'var(--radius-chip)',
                  color: 'var(--text)',
                }}
              />
            ) : (
              <button
                type="button"
                onClick={() => setRenaming(true)}
                title="Click to rename (F2)"
                className="block max-w-[180px] truncate text-left text-[13px] font-semibold hover:opacity-80"
                style={{ color: 'var(--text)' }}
              >
                {node.name || node.id}
              </button>
            )}
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {getNodeTypeLabel(node.type, node.aaa_role)}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1">
          {onExpand && (
            <button
              type="button"
              onClick={onExpand}
              aria-label="Expand step detail modal"
              title="Expand view"
              className="inline-flex h-7 w-7 items-center justify-center"
              style={{ color: 'var(--text-muted)', borderRadius: 'var(--radius-chip)' }}
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close inspector"
              title="Close (Esc)"
              className="inline-flex h-7 w-7 items-center justify-center"
              style={{ color: 'var(--text-muted)', borderRadius: 'var(--radius-chip)' }}
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div
        className="vk-inspector-tabs flex border-b px-2"
        style={{ borderColor: 'var(--border)', background: 'var(--surface-1)' }}
      >
        {tabs.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className="relative flex items-center gap-1.5 px-3 py-2 text-[12px] font-medium"
              style={{ color: active ? 'var(--text)' : 'var(--text-muted)' }}
            >
              <span>{t.label}</span>
              {t.count !== undefined && (
                <span
                  className="px-1.5 py-0.5 font-mono text-[10px] tabular-nums"
                  style={{
                    background: active ? 'var(--accent-soft)' : 'var(--surface-2)',
                    color: active ? 'var(--accent)' : 'var(--text-muted)',
                    borderRadius: 'var(--radius-chip)',
                  }}
                >
                  {t.count}
                </span>
              )}
              {active && (
                <span
                  className="absolute bottom-0 left-2 right-2 h-[2px]"
                  style={{ background: 'var(--accent)' }}
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Body */}
      <div className="vk-inspector-body flex-1 space-y-5 overflow-y-auto p-4">
        {tab === 'arrange' && (
          <details className="vk-inspector-section" open>
            <summary>
              <span>Flow variables</span>
              <span className="vk-inspector-section-meta">
                {varEntries.length === 0
                  ? 'None configured'
                  : `${varEntries.length} configured`}
              </span>
            </summary>
            <div className="vk-inspector-section-content">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Variables
              </span>
              <button
                type="button"
                onClick={() =>
                  updateConfig({ vars: { ...varsObj, [`var_${varEntries.length + 1}`]: '' } })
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
            {varEntries.map(([k, v]) => (
              <div key={k} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={k}
                  onChange={(e) => {
                    const next: Record<string, string> = {};
                    for (const [ek, ev] of varEntries) {
                      next[ek === k ? e.target.value : ek] = ev;
                    }
                    updateConfig({ vars: next });
                  }}
                  aria-label="Variable key"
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
                  onChange={(e) => updateConfig({ vars: { ...varsObj, [k]: e.target.value } })}
                  aria-label={`Variable ${k} value`}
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
                    const next = { ...varsObj };
                    delete next[k];
                    updateConfig({ vars: next });
                  }}
                  aria-label={`Delete variable ${k}`}
                  className="inline-flex h-8 w-8 items-center justify-center"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
            </div>
          </details>
        )}

        {tab === 'request' && (
          <details className="vk-inspector-section" open>
            <summary>
              <span>Step configuration</span>
              <span className="vk-inspector-section-meta">
                {getNodeTypeLabel(node.type, node.aaa_role)}
              </span>
            </summary>
            <div className="vk-inspector-section-content">
        {tab === 'request' && node.type === 'http_act' && (
          <>
            <div className="space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Method
              </span>
              <div
                className="grid grid-cols-6 gap-1 p-1"
                style={{ background: 'var(--surface-2)', borderRadius: 'var(--radius-control)' }}
              >
                {HTTP_METHODS.map((m) => {
                  const active = method === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => updateConfig({ method: m })}
                      className="w-full border py-1.5 font-mono text-[11px] font-semibold transition-colors"
                      style={{
                        background: active ? `var(--method-${m.toLowerCase()}-soft)` : 'transparent',
                        borderColor: active
                          ? `var(--method-${m.toLowerCase()})`
                          : 'transparent',
                        color: active ? `var(--method-${m.toLowerCase()})` : 'var(--text-muted)',
                        borderRadius: 'var(--radius-chip)',
                      }}
                    >
                      {m}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Endpoint URL
              </span>
              <TemplateInput
                value={url}
                onChange={(val) => updateConfig({ url: val })}
                flowVars={flowVars}
                placeholder="https://api.example.com/v1/health"
                ariaLabel="Endpoint URL"
                invalid={urlInvalid}
                highlightInline
              />
              {urlInvalid && (
                <div className="flex items-center gap-1 text-[11px]" style={{ color: 'var(--fail-strong)' }}>
                  <StatusGlyph status="failed" className="h-3.5 w-3.5" />
                  {url.trim() ? 'Enter a valid HTTP or HTTPS URL.' : 'Endpoint URL is required.'}
                </div>
              )}
            </div>

            <details className="vk-inspector-section" open={headerEntries.length > 0}>
              <summary>
                <span>Headers · {headerEntries.length}</span>
                {headerEntries.length === 0 && (
                  <span className="vk-inspector-section-meta">Optional</span>
                )}
              </summary>
              <div className="vk-inspector-section-content">
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={addHeader}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[12px] font-medium"
                    style={{
                      background: 'var(--surface-2)',
                      color: 'var(--text)',
                      borderRadius: 'var(--radius-chip)',
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" /> Add header
                  </button>
                </div>
                {headerEntries.length === 0 ? (
                  <div className="text-[12px]" style={{ color: 'var(--text-faint)' }}>
                    Add custom request headers when needed.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {headerEntries.map(([k, v]) => (
                      <div key={k} className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)_32px] items-center gap-2">
                        <input
                          type="text"
                          value={k}
                          onChange={(e) => updateHeader(k, e.target.value, v)}
                          placeholder="Header name"
                          aria-label="Header name"
                          className="min-w-0 border px-2 font-mono text-[12px]"
                          style={{
                            height: 'var(--control-h)',
                            background: 'var(--surface-2)',
                            borderColor: 'var(--border)',
                            color: 'var(--text)',
                            borderRadius: 'var(--radius-control)',
                          }}
                        />
                        <input
                          type="text"
                          value={v}
                          onChange={(e) => updateHeader(k, k, e.target.value)}
                          placeholder="Value"
                          aria-label={`Header value for ${k}`}
                          className="min-w-0 border px-2 font-mono text-[12px]"
                          style={{
                            height: 'var(--control-h)',
                            background: 'var(--surface-2)',
                            borderColor: 'var(--border)',
                            color: 'var(--text)',
                            borderRadius: 'var(--radius-control)',
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => removeHeader(k)}
                          aria-label={`Delete header ${k}`}
                          className="inline-flex h-8 w-8 items-center justify-center"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </details>

            <details className="vk-inspector-section" open={bodyDraft.length > 0}>
              <summary>
                <span>Request body · {requestBodyCount}</span>
                <span className="vk-inspector-section-meta">
                  {bodyDraft.length > 0 ? (bodyMode === 'json' ? 'JSON' : 'Text') : 'Optional'}
                </span>
              </summary>
              <div className="vk-inspector-section-content">
                <div className="flex items-center justify-between">
                  <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    Payload sent with this request
                  </span>
                  <div
                    className="inline-flex p-0.5 text-[11px]"
                    style={{ background: 'var(--surface-2)', borderRadius: 'var(--radius-chip)' }}
                  >
                    {(['json', 'text'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setBodyMode(m)}
                        className="px-2 py-0.5 font-medium"
                        style={{
                          background: bodyMode === m ? 'var(--surface-1)' : 'transparent',
                          color: bodyMode === m ? 'var(--text)' : 'var(--text-muted)',
                          borderRadius: 'var(--radius-chip)',
                        }}
                      >
                        {m === 'json' ? 'JSON' : 'Text'}
                      </button>
                    ))}
                  </div>
                </div>
                <TemplateInput
                  multiline
                  rows={5}
                  value={bodyDraft}
                  onChange={handleBodyChange}
                  flowVars={flowVars}
                  placeholder={bodyMode === 'json' ? '{"email": "{{env.TEST_EMAIL}}"}' : 'Raw body...'}
                  ariaLabel="Request body"
                  invalid={Boolean(jsonError)}
                />
                {jsonError && (
                  <div className="text-[11px]" style={{ color: 'var(--fail-strong)' }}>
                    Invalid JSON: {jsonError}
                  </div>
                )}
              </div>
            </details>
          </>
        )}

        {tab === 'request' && node.type === 'cli_act' && (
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
                  Array.isArray(node.config?.args)
                    ? (node.config.args as string[]).join('\n')
                    : ''
                }
                onChange={(e) =>
                  updateConfig({
                    args: e.target.value
                      .split('\n')
                      .filter((line) => line.length > 0),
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
        )}

        {tab === 'request' && node.type === 'browser_act' && (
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
                  onClick={() => {
                    const prev = Array.isArray(node.config?.steps)
                      ? (node.config.steps as Array<Record<string, unknown>>)
                      : [];
                    updateConfig({
                      steps: [...prev, { action: 'assert_text', selector: 'h1', contains: '' }],
                    });
                  }}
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

              {(Array.isArray(node.config?.steps)
                ? (node.config.steps as Array<Record<string, unknown>>)
                : []
              ).map((step, idx, allSteps) => {
                const action = String(step.action ?? 'wait_for');
                const updateStep = (patch: Record<string, unknown>) => {
                  const next = allSteps.map((s, i) => (i === idx ? { ...s, ...patch } : s));
                  updateConfig({ steps: next });
                };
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
                        onClick={() => {
                          const next = allSteps.filter((_, i) => i !== idx);
                          updateConfig({ steps: next });
                        }}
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
        )}

        {tab === 'request' && node.type === 'tcp_act' && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2 space-y-1.5">
                <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Host
                </span>
                <TemplateInput
                  value={String(node.config?.host ?? '')}
                  onChange={(val) => updateConfig({ host: val })}
                  flowVars={flowVars}
                  placeholder="db.internal.example.com"
                  ariaLabel="TCP host"
                />
              </div>
              <label className="block space-y-1.5">
                <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Port
                </span>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={Number(node.config?.port ?? 5432)}
                  onChange={(e) => updateConfig({ port: Number(e.target.value) || 80 })}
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

            <div className="space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Send payload (optional)
              </span>
              <TemplateInput
                value={String(node.config?.send ?? '')}
                onChange={(val) => updateConfig({ send: val || undefined })}
                flowVars={flowVars}
                placeholder="PING\r\n"
                ariaLabel="TCP send payload"
              />
            </div>

            <label className="flex items-center justify-between text-[12px]">
              <span style={{ color: 'var(--text)' }}>Read banner response</span>
              <input
                type="checkbox"
                checked={Boolean(node.config?.expect_banner)}
                onChange={(e) => updateConfig({ expect_banner: e.target.checked })}
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Timeout (ms)
              </span>
              <input
                type="number"
                min={100}
                value={Number(node.config?.timeout_ms ?? 5000)}
                onChange={(e) => updateConfig({ timeout_ms: Number(e.target.value) || 5000 })}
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
        )}

        {tab === 'request' && node.type === 'dns_act' && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Hostname
              </span>
              <TemplateInput
                value={String(node.config?.host ?? '')}
                onChange={(val) => updateConfig({ host: val })}
                flowVars={flowVars}
                placeholder="api.example.com"
                ariaLabel="DNS hostname"
              />
            </div>

            <div className="space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Record type
              </span>
              <CustomSelect
                value={String(node.config?.record_type ?? 'ANY')}
                onChange={(val) => updateConfig({ record_type: val })}
                ariaLabel="DNS record type"
                options={[
                  { value: 'ANY', label: 'Any (A or AAAA)' },
                  { value: 'A', label: 'A (IPv4)' },
                  { value: 'AAAA', label: 'AAAA (IPv6)' },
                ]}
              />
            </div>

            <div className="space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Expected IP (optional)
              </span>
              <TemplateInput
                value={String(node.config?.expect_ip ?? '')}
                onChange={(val) => updateConfig({ expect_ip: val || undefined })}
                flowVars={flowVars}
                placeholder="93.184.216.34"
                ariaLabel="Expected resolved IP"
              />
            </div>

            <label className="block space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Timeout (ms)
              </span>
              <input
                type="number"
                min={100}
                value={Number(node.config?.timeout_ms ?? 5000)}
                onChange={(e) => updateConfig({ timeout_ms: Number(e.target.value) || 5000 })}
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
        )}

        {tab === 'request' && node.type === 'tls_act' && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2 space-y-1.5">
                <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Host
                </span>
                <TemplateInput
                  value={String(node.config?.host ?? '')}
                  onChange={(val) => updateConfig({ host: val })}
                  flowVars={flowVars}
                  placeholder="api.example.com"
                  ariaLabel="TLS host"
                />
              </div>
              <label className="block space-y-1.5">
                <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Port
                </span>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={Number(node.config?.port ?? 443)}
                  onChange={(e) => updateConfig({ port: Number(e.target.value) || 443 })}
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

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1.5">
                <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Min days valid
                </span>
                <input
                  type="number"
                  min={0}
                  value={Number(node.config?.min_days_remaining ?? 14)}
                  onChange={(e) =>
                    updateConfig({ min_days_remaining: Math.max(0, Number(e.target.value) || 0) })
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
          </div>
        )}

        {tab === 'request' && node.type === 'graphql_act' && (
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
                  <StatusGlyph status="failed" className="h-3.5 w-3.5" />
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
                    onChange={(e) =>
                      updateConfig({ headers: { ...headersObj, [k]: e.target.value } })
                    }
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
        )}

        {tab === 'request' && node.type === 'browser_act' && (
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
                  onClick={() => {
                    const prev = Array.isArray(node.config?.steps)
                      ? (node.config.steps as Array<Record<string, unknown>>)
                      : [];
                    updateConfig({
                      steps: [...prev, { action: 'assert_text', selector: 'h1', contains: '' }],
                    });
                  }}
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

              {(Array.isArray(node.config?.steps)
                ? (node.config.steps as Array<Record<string, unknown>>)
                : []
              ).map((step, idx, allSteps) => {
                const action = String(step.action ?? 'wait_for');
                const updateStep = (patch: Record<string, unknown>) => {
                  const next = allSteps.map((s, i) => (i === idx ? { ...s, ...patch } : s));
                  updateConfig({ steps: next });
                };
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
                        onClick={() => {
                          const next = allSteps.filter((_, i) => i !== idx);
                          updateConfig({ steps: next });
                        }}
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
        )}

        {tab === 'request' && node.type === 'tcp_act' && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2 space-y-1.5">
                <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Host
                </span>
                <TemplateInput
                  value={String(node.config?.host ?? '')}
                  onChange={(val) => updateConfig({ host: val })}
                  flowVars={flowVars}
                  placeholder="db.internal.example.com"
                  ariaLabel="TCP host"
                />
              </div>
              <label className="block space-y-1.5">
                <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Port
                </span>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={Number(node.config?.port ?? 5432)}
                  onChange={(e) => updateConfig({ port: Number(e.target.value) || 80 })}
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

            <div className="space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Send payload (optional)
              </span>
              <TemplateInput
                value={String(node.config?.send ?? '')}
                onChange={(val) => updateConfig({ send: val || undefined })}
                flowVars={flowVars}
                placeholder="PING\r\n"
                ariaLabel="TCP send payload"
              />
            </div>

            <label className="flex items-center justify-between text-[12px]">
              <span style={{ color: 'var(--text)' }}>Read banner response</span>
              <input
                type="checkbox"
                checked={Boolean(node.config?.expect_banner)}
                onChange={(e) => updateConfig({ expect_banner: e.target.checked })}
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Timeout (ms)
              </span>
              <input
                type="number"
                min={100}
                value={Number(node.config?.timeout_ms ?? 5000)}
                onChange={(e) => updateConfig({ timeout_ms: Number(e.target.value) || 5000 })}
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
        )}

        {tab === 'request' && node.type === 'dns_act' && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Hostname
              </span>
              <TemplateInput
                value={String(node.config?.host ?? '')}
                onChange={(val) => updateConfig({ host: val })}
                flowVars={flowVars}
                placeholder="api.example.com"
                ariaLabel="DNS hostname"
              />
            </div>

            <div className="space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Record type
              </span>
              <CustomSelect
                value={String(node.config?.record_type ?? 'ANY')}
                onChange={(val) => updateConfig({ record_type: val })}
                ariaLabel="DNS record type"
                options={[
                  { value: 'ANY', label: 'Any (A or AAAA)' },
                  { value: 'A', label: 'A (IPv4)' },
                  { value: 'AAAA', label: 'AAAA (IPv6)' },
                ]}
              />
            </div>

            <div className="space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Expected IP (optional)
              </span>
              <TemplateInput
                value={String(node.config?.expect_ip ?? '')}
                onChange={(val) => updateConfig({ expect_ip: val || undefined })}
                flowVars={flowVars}
                placeholder="93.184.216.34"
                ariaLabel="Expected resolved IP"
              />
            </div>

            <label className="block space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Timeout (ms)
              </span>
              <input
                type="number"
                min={100}
                value={Number(node.config?.timeout_ms ?? 5000)}
                onChange={(e) => updateConfig({ timeout_ms: Number(e.target.value) || 5000 })}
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
        )}

        {tab === 'request' && node.type === 'tls_act' && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2 space-y-1.5">
                <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Host
                </span>
                <TemplateInput
                  value={String(node.config?.host ?? '')}
                  onChange={(val) => updateConfig({ host: val })}
                  flowVars={flowVars}
                  placeholder="api.example.com"
                  ariaLabel="TLS host"
                />
              </div>
              <label className="block space-y-1.5">
                <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Port
                </span>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={Number(node.config?.port ?? 443)}
                  onChange={(e) => updateConfig({ port: Number(e.target.value) || 443 })}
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

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1.5">
                <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Min days valid
                </span>
                <input
                  type="number"
                  min={0}
                  value={Number(node.config?.min_days_remaining ?? 14)}
                  onChange={(e) =>
                    updateConfig({ min_days_remaining: Math.max(0, Number(e.target.value) || 0) })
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
          </div>
        )}

        {tab === 'request' && node.type === 'ws_act' && (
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
        )}

        {tab === 'request' && node.type === 'browser_act' && (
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
                  onClick={() => {
                    const prev = Array.isArray(node.config?.steps)
                      ? (node.config.steps as Array<Record<string, unknown>>)
                      : [];
                    updateConfig({
                      steps: [...prev, { action: 'assert_text', selector: 'h1', contains: '' }],
                    });
                  }}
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

              {(Array.isArray(node.config?.steps)
                ? (node.config.steps as Array<Record<string, unknown>>)
                : []
              ).map((step, idx, allSteps) => {
                const action = String(step.action ?? 'wait_for');
                const updateStep = (patch: Record<string, unknown>) => {
                  const next = allSteps.map((s, i) => (i === idx ? { ...s, ...patch } : s));
                  updateConfig({ steps: next });
                };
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
                        onClick={() => {
                          const next = allSteps.filter((_, i) => i !== idx);
                          updateConfig({ steps: next });
                        }}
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
        )}

        {tab === 'request' && node.type === 'tcp_act' && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2 space-y-1.5">
                <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Host
                </span>
                <TemplateInput
                  value={String(node.config?.host ?? '')}
                  onChange={(val) => updateConfig({ host: val })}
                  flowVars={flowVars}
                  placeholder="db.internal.example.com"
                  ariaLabel="TCP host"
                />
              </div>
              <label className="block space-y-1.5">
                <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Port
                </span>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={Number(node.config?.port ?? 5432)}
                  onChange={(e) => updateConfig({ port: Number(e.target.value) || 80 })}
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

            <div className="space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Send payload (optional)
              </span>
              <TemplateInput
                value={String(node.config?.send ?? '')}
                onChange={(val) => updateConfig({ send: val || undefined })}
                flowVars={flowVars}
                placeholder="PING\r\n"
                ariaLabel="TCP send payload"
              />
            </div>

            <label className="flex items-center justify-between text-[12px]">
              <span style={{ color: 'var(--text)' }}>Read banner response</span>
              <input
                type="checkbox"
                checked={Boolean(node.config?.expect_banner)}
                onChange={(e) => updateConfig({ expect_banner: e.target.checked })}
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Timeout (ms)
              </span>
              <input
                type="number"
                min={100}
                value={Number(node.config?.timeout_ms ?? 5000)}
                onChange={(e) => updateConfig({ timeout_ms: Number(e.target.value) || 5000 })}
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
        )}

        {tab === 'request' && node.type === 'dns_act' && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Hostname
              </span>
              <TemplateInput
                value={String(node.config?.host ?? '')}
                onChange={(val) => updateConfig({ host: val })}
                flowVars={flowVars}
                placeholder="api.example.com"
                ariaLabel="DNS hostname"
              />
            </div>

            <div className="space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Record type
              </span>
              <CustomSelect
                value={String(node.config?.record_type ?? 'ANY')}
                onChange={(val) => updateConfig({ record_type: val })}
                ariaLabel="DNS record type"
                options={[
                  { value: 'ANY', label: 'Any (A or AAAA)' },
                  { value: 'A', label: 'A (IPv4)' },
                  { value: 'AAAA', label: 'AAAA (IPv6)' },
                ]}
              />
            </div>

            <div className="space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Expected IP (optional)
              </span>
              <TemplateInput
                value={String(node.config?.expect_ip ?? '')}
                onChange={(val) => updateConfig({ expect_ip: val || undefined })}
                flowVars={flowVars}
                placeholder="93.184.216.34"
                ariaLabel="Expected resolved IP"
              />
            </div>

            <label className="block space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Timeout (ms)
              </span>
              <input
                type="number"
                min={100}
                value={Number(node.config?.timeout_ms ?? 5000)}
                onChange={(e) => updateConfig({ timeout_ms: Number(e.target.value) || 5000 })}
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
        )}

        {tab === 'request' && node.type === 'tls_act' && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2 space-y-1.5">
                <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Host
                </span>
                <TemplateInput
                  value={String(node.config?.host ?? '')}
                  onChange={(val) => updateConfig({ host: val })}
                  flowVars={flowVars}
                  placeholder="api.example.com"
                  ariaLabel="TLS host"
                />
              </div>
              <label className="block space-y-1.5">
                <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Port
                </span>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={Number(node.config?.port ?? 443)}
                  onChange={(e) => updateConfig({ port: Number(e.target.value) || 443 })}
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

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1.5">
                <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Min days valid
                </span>
                <input
                  type="number"
                  min={0}
                  value={Number(node.config?.min_days_remaining ?? 14)}
                  onChange={(e) =>
                    updateConfig({ min_days_remaining: Math.max(0, Number(e.target.value) || 0) })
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
          </div>
        )}

        {tab === 'request' && node.type === 'adapter_act' && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Framework
              </span>
              <CustomSelect
                value={String(node.config?.framework ?? 'pytest')}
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
                  Array.isArray(node.config?.args)
                    ? (node.config.args as string[]).join('\n')
                    : ''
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

            {['pytest', 'pest', 'junit'].includes(String(node.config?.framework ?? 'pytest')) && (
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
                onChange={(e) =>
                  updateConfig({ timeout_ms: Number(e.target.value) || 60000 })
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
        )}

        {tab === 'request' && node.type === 'browser_act' && (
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
                  onClick={() => {
                    const prev = Array.isArray(node.config?.steps)
                      ? (node.config.steps as Array<Record<string, unknown>>)
                      : [];
                    updateConfig({
                      steps: [...prev, { action: 'assert_text', selector: 'h1', contains: '' }],
                    });
                  }}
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

              {(Array.isArray(node.config?.steps)
                ? (node.config.steps as Array<Record<string, unknown>>)
                : []
              ).map((step, idx, allSteps) => {
                const action = String(step.action ?? 'wait_for');
                const updateStep = (patch: Record<string, unknown>) => {
                  const next = allSteps.map((s, i) => (i === idx ? { ...s, ...patch } : s));
                  updateConfig({ steps: next });
                };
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
                        onClick={() => {
                          const next = allSteps.filter((_, i) => i !== idx);
                          updateConfig({ steps: next });
                        }}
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
        )}

        {tab === 'request' && node.type === 'tcp_act' && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2 space-y-1.5">
                <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Host
                </span>
                <TemplateInput
                  value={String(node.config?.host ?? '')}
                  onChange={(val) => updateConfig({ host: val })}
                  flowVars={flowVars}
                  placeholder="db.internal.example.com"
                  ariaLabel="TCP host"
                />
              </div>
              <label className="block space-y-1.5">
                <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Port
                </span>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={Number(node.config?.port ?? 5432)}
                  onChange={(e) => updateConfig({ port: Number(e.target.value) || 80 })}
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

            <div className="space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Send payload (optional)
              </span>
              <TemplateInput
                value={String(node.config?.send ?? '')}
                onChange={(val) => updateConfig({ send: val || undefined })}
                flowVars={flowVars}
                placeholder="PING\r\n"
                ariaLabel="TCP send payload"
              />
            </div>

            <label className="flex items-center justify-between text-[12px]">
              <span style={{ color: 'var(--text)' }}>Read banner response</span>
              <input
                type="checkbox"
                checked={Boolean(node.config?.expect_banner)}
                onChange={(e) => updateConfig({ expect_banner: e.target.checked })}
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Timeout (ms)
              </span>
              <input
                type="number"
                min={100}
                value={Number(node.config?.timeout_ms ?? 5000)}
                onChange={(e) => updateConfig({ timeout_ms: Number(e.target.value) || 5000 })}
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
        )}

        {tab === 'request' && node.type === 'dns_act' && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Hostname
              </span>
              <TemplateInput
                value={String(node.config?.host ?? '')}
                onChange={(val) => updateConfig({ host: val })}
                flowVars={flowVars}
                placeholder="api.example.com"
                ariaLabel="DNS hostname"
              />
            </div>

            <div className="space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Record type
              </span>
              <CustomSelect
                value={String(node.config?.record_type ?? 'ANY')}
                onChange={(val) => updateConfig({ record_type: val })}
                ariaLabel="DNS record type"
                options={[
                  { value: 'ANY', label: 'Any (A or AAAA)' },
                  { value: 'A', label: 'A (IPv4)' },
                  { value: 'AAAA', label: 'AAAA (IPv6)' },
                ]}
              />
            </div>

            <div className="space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Expected IP (optional)
              </span>
              <TemplateInput
                value={String(node.config?.expect_ip ?? '')}
                onChange={(val) => updateConfig({ expect_ip: val || undefined })}
                flowVars={flowVars}
                placeholder="93.184.216.34"
                ariaLabel="Expected resolved IP"
              />
            </div>

            <label className="block space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Timeout (ms)
              </span>
              <input
                type="number"
                min={100}
                value={Number(node.config?.timeout_ms ?? 5000)}
                onChange={(e) => updateConfig({ timeout_ms: Number(e.target.value) || 5000 })}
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
        )}

        {tab === 'request' && node.type === 'tls_act' && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2 space-y-1.5">
                <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Host
                </span>
                <TemplateInput
                  value={String(node.config?.host ?? '')}
                  onChange={(val) => updateConfig({ host: val })}
                  flowVars={flowVars}
                  placeholder="api.example.com"
                  ariaLabel="TLS host"
                />
              </div>
              <label className="block space-y-1.5">
                <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Port
                </span>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={Number(node.config?.port ?? 443)}
                  onChange={(e) => updateConfig({ port: Number(e.target.value) || 443 })}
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

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1.5">
                <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Min days valid
                </span>
                <input
                  type="number"
                  min={0}
                  value={Number(node.config?.min_days_remaining ?? 14)}
                  onChange={(e) =>
                    updateConfig({ min_days_remaining: Math.max(0, Number(e.target.value) || 0) })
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
          </div>
        )}

        {tab === 'request' && node.type === 'graphql_act' && (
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
                  <StatusGlyph status="failed" className="h-3.5 w-3.5" />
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
                    onChange={(e) =>
                      updateConfig({ headers: { ...headersObj, [k]: e.target.value } })
                    }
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
        )}

        {tab === 'request' && node.type === 'browser_act' && (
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
                  onClick={() => {
                    const prev = Array.isArray(node.config?.steps)
                      ? (node.config.steps as Array<Record<string, unknown>>)
                      : [];
                    updateConfig({
                      steps: [...prev, { action: 'assert_text', selector: 'h1', contains: '' }],
                    });
                  }}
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

              {(Array.isArray(node.config?.steps)
                ? (node.config.steps as Array<Record<string, unknown>>)
                : []
              ).map((step, idx, allSteps) => {
                const action = String(step.action ?? 'wait_for');
                const updateStep = (patch: Record<string, unknown>) => {
                  const next = allSteps.map((s, i) => (i === idx ? { ...s, ...patch } : s));
                  updateConfig({ steps: next });
                };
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
                        onClick={() => {
                          const next = allSteps.filter((_, i) => i !== idx);
                          updateConfig({ steps: next });
                        }}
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
        )}

        {tab === 'request' && node.type === 'tcp_act' && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2 space-y-1.5">
                <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Host
                </span>
                <TemplateInput
                  value={String(node.config?.host ?? '')}
                  onChange={(val) => updateConfig({ host: val })}
                  flowVars={flowVars}
                  placeholder="db.internal.example.com"
                  ariaLabel="TCP host"
                />
              </div>
              <label className="block space-y-1.5">
                <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Port
                </span>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={Number(node.config?.port ?? 5432)}
                  onChange={(e) => updateConfig({ port: Number(e.target.value) || 80 })}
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

            <div className="space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Send payload (optional)
              </span>
              <TemplateInput
                value={String(node.config?.send ?? '')}
                onChange={(val) => updateConfig({ send: val || undefined })}
                flowVars={flowVars}
                placeholder="PING\r\n"
                ariaLabel="TCP send payload"
              />
            </div>

            <label className="flex items-center justify-between text-[12px]">
              <span style={{ color: 'var(--text)' }}>Read banner response</span>
              <input
                type="checkbox"
                checked={Boolean(node.config?.expect_banner)}
                onChange={(e) => updateConfig({ expect_banner: e.target.checked })}
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Timeout (ms)
              </span>
              <input
                type="number"
                min={100}
                value={Number(node.config?.timeout_ms ?? 5000)}
                onChange={(e) => updateConfig({ timeout_ms: Number(e.target.value) || 5000 })}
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
        )}

        {tab === 'request' && node.type === 'dns_act' && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Hostname
              </span>
              <TemplateInput
                value={String(node.config?.host ?? '')}
                onChange={(val) => updateConfig({ host: val })}
                flowVars={flowVars}
                placeholder="api.example.com"
                ariaLabel="DNS hostname"
              />
            </div>

            <div className="space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Record type
              </span>
              <CustomSelect
                value={String(node.config?.record_type ?? 'ANY')}
                onChange={(val) => updateConfig({ record_type: val })}
                ariaLabel="DNS record type"
                options={[
                  { value: 'ANY', label: 'Any (A or AAAA)' },
                  { value: 'A', label: 'A (IPv4)' },
                  { value: 'AAAA', label: 'AAAA (IPv6)' },
                ]}
              />
            </div>

            <div className="space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Expected IP (optional)
              </span>
              <TemplateInput
                value={String(node.config?.expect_ip ?? '')}
                onChange={(val) => updateConfig({ expect_ip: val || undefined })}
                flowVars={flowVars}
                placeholder="93.184.216.34"
                ariaLabel="Expected resolved IP"
              />
            </div>

            <label className="block space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Timeout (ms)
              </span>
              <input
                type="number"
                min={100}
                value={Number(node.config?.timeout_ms ?? 5000)}
                onChange={(e) => updateConfig({ timeout_ms: Number(e.target.value) || 5000 })}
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
        )}

        {tab === 'request' && node.type === 'tls_act' && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2 space-y-1.5">
                <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Host
                </span>
                <TemplateInput
                  value={String(node.config?.host ?? '')}
                  onChange={(val) => updateConfig({ host: val })}
                  flowVars={flowVars}
                  placeholder="api.example.com"
                  ariaLabel="TLS host"
                />
              </div>
              <label className="block space-y-1.5">
                <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Port
                </span>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={Number(node.config?.port ?? 443)}
                  onChange={(e) => updateConfig({ port: Number(e.target.value) || 443 })}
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

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1.5">
                <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Min days valid
                </span>
                <input
                  type="number"
                  min={0}
                  value={Number(node.config?.min_days_remaining ?? 14)}
                  onChange={(e) =>
                    updateConfig({ min_days_remaining: Math.max(0, Number(e.target.value) || 0) })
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
          </div>
        )}

        {tab === 'request' && node.type === 'ws_act' && (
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
        )}

        {tab === 'request' && node.type === 'browser_act' && (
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
                  onClick={() => {
                    const prev = Array.isArray(node.config?.steps)
                      ? (node.config.steps as Array<Record<string, unknown>>)
                      : [];
                    updateConfig({
                      steps: [...prev, { action: 'assert_text', selector: 'h1', contains: '' }],
                    });
                  }}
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

              {(Array.isArray(node.config?.steps)
                ? (node.config.steps as Array<Record<string, unknown>>)
                : []
              ).map((step, idx, allSteps) => {
                const action = String(step.action ?? 'wait_for');
                const updateStep = (patch: Record<string, unknown>) => {
                  const next = allSteps.map((s, i) => (i === idx ? { ...s, ...patch } : s));
                  updateConfig({ steps: next });
                };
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
                        onClick={() => {
                          const next = allSteps.filter((_, i) => i !== idx);
                          updateConfig({ steps: next });
                        }}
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
        )}

        {tab === 'request' && node.type === 'tcp_act' && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2 space-y-1.5">
                <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Host
                </span>
                <TemplateInput
                  value={String(node.config?.host ?? '')}
                  onChange={(val) => updateConfig({ host: val })}
                  flowVars={flowVars}
                  placeholder="db.internal.example.com"
                  ariaLabel="TCP host"
                />
              </div>
              <label className="block space-y-1.5">
                <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Port
                </span>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={Number(node.config?.port ?? 5432)}
                  onChange={(e) => updateConfig({ port: Number(e.target.value) || 80 })}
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

            <div className="space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Send payload (optional)
              </span>
              <TemplateInput
                value={String(node.config?.send ?? '')}
                onChange={(val) => updateConfig({ send: val || undefined })}
                flowVars={flowVars}
                placeholder="PING\r\n"
                ariaLabel="TCP send payload"
              />
            </div>

            <label className="flex items-center justify-between text-[12px]">
              <span style={{ color: 'var(--text)' }}>Read banner response</span>
              <input
                type="checkbox"
                checked={Boolean(node.config?.expect_banner)}
                onChange={(e) => updateConfig({ expect_banner: e.target.checked })}
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Timeout (ms)
              </span>
              <input
                type="number"
                min={100}
                value={Number(node.config?.timeout_ms ?? 5000)}
                onChange={(e) => updateConfig({ timeout_ms: Number(e.target.value) || 5000 })}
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
        )}

        {tab === 'request' && node.type === 'dns_act' && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Hostname
              </span>
              <TemplateInput
                value={String(node.config?.host ?? '')}
                onChange={(val) => updateConfig({ host: val })}
                flowVars={flowVars}
                placeholder="api.example.com"
                ariaLabel="DNS hostname"
              />
            </div>

            <div className="space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Record type
              </span>
              <CustomSelect
                value={String(node.config?.record_type ?? 'ANY')}
                onChange={(val) => updateConfig({ record_type: val })}
                ariaLabel="DNS record type"
                options={[
                  { value: 'ANY', label: 'Any (A or AAAA)' },
                  { value: 'A', label: 'A (IPv4)' },
                  { value: 'AAAA', label: 'AAAA (IPv6)' },
                ]}
              />
            </div>

            <div className="space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Expected IP (optional)
              </span>
              <TemplateInput
                value={String(node.config?.expect_ip ?? '')}
                onChange={(val) => updateConfig({ expect_ip: val || undefined })}
                flowVars={flowVars}
                placeholder="93.184.216.34"
                ariaLabel="Expected resolved IP"
              />
            </div>

            <label className="block space-y-1.5">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Timeout (ms)
              </span>
              <input
                type="number"
                min={100}
                value={Number(node.config?.timeout_ms ?? 5000)}
                onChange={(e) => updateConfig({ timeout_ms: Number(e.target.value) || 5000 })}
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
        )}

        {tab === 'request' && node.type === 'tls_act' && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2 space-y-1.5">
                <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Host
                </span>
                <TemplateInput
                  value={String(node.config?.host ?? '')}
                  onChange={(val) => updateConfig({ host: val })}
                  flowVars={flowVars}
                  placeholder="api.example.com"
                  ariaLabel="TLS host"
                />
              </div>
              <label className="block space-y-1.5">
                <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Port
                </span>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={Number(node.config?.port ?? 443)}
                  onChange={(e) => updateConfig({ port: Number(e.target.value) || 443 })}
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

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1.5">
                <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Min days valid
                </span>
                <input
                  type="number"
                  min={0}
                  value={Number(node.config?.min_days_remaining ?? 14)}
                  onChange={(e) =>
                    updateConfig({ min_days_remaining: Math.max(0, Number(e.target.value) || 0) })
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
          </div>
        )}

        {tab === 'request' && node.type === 'delay' && (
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
        )}

        {tab === 'request' && node.type === 'subflow' && (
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
        )}
            </div>
          </details>
        )}

        {tab === 'assert' && (
          <div className="space-y-3">
            <div className="relative flex items-center justify-between" ref={addMenuRef}>
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Assertions
              </span>
              <button
                type="button"
                onClick={() => setAddMenuOpen((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[12px] font-medium"
                style={{
                  background: 'var(--accent-soft)',
                  color: 'var(--accent)',
                  borderRadius: 'var(--radius-control)',
                }}
              >
                <Plus className="h-3.5 w-3.5" /> Add assertion
              </button>

              {addMenuOpen && (
                <div
                  className="absolute right-0 top-8 w-64 border p-1"
                  style={{
                    zIndex: 'var(--z-popover)',
                    background: 'var(--surface-1)',
                    borderColor: 'var(--border-strong)',
                    borderRadius: 'var(--radius-control)',
                    boxShadow: 'var(--shadow-float)',
                  }}
                >
                  {Object.entries(ASSERTION_META).map(([kind, info]) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => addAssertion(kind)}
                      className="block w-full px-2.5 py-1.5 text-left transition-colors hover:opacity-85"
                      style={{ borderRadius: 'var(--radius-chip)' }}
                    >
                      <div className="text-[12px] font-medium" style={{ color: 'var(--text)' }}>
                        {info.label}
                      </div>
                      <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {info.description}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {assertions.length === 0 ? (
              <div
                className="border p-3 text-[12px]"
                style={{
                  borderColor: 'var(--border)',
                  color: 'var(--text-muted)',
                  borderRadius: 'var(--radius-control)',
                }}
              >
                No assertions configured yet. Add a rule to verify status code, JSONPath, regex, or latency.
              </div>
            ) : (
              <div className="space-y-2">
                {assertions.map((rule, idx) => (
                  <AssertionCard
                    key={idx}
                    rule={rule}
                    index={idx}
                    total={assertions.length}
                    outcome={runResult?.assertions[idx]}
                    onChange={(patch) => updateAssertion(idx, patch)}
                    onMove={(dir) => moveAssertion(idx, dir)}
                    onDelete={() => removeAssertion(idx)}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'settings' && (
          <div className="space-y-3">
            <details className="vk-inspector-section" open>
              <summary>
                <span>Step behavior</span>
                <span className="vk-inspector-section-meta">
                  {node.type === 'http_act' ? 'Role and HTTP options' : 'Role'}
                </span>
              </summary>
              <div className="vk-inspector-section-content">
                <div className="space-y-1.5">
                  <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                    Step role
                  </span>
                  <CustomSelect
                    value={node.aaa_role ?? 'act_assert'}
                    onChange={(val) => onChange({ ...node, aaa_role: val as AaaRole })}
                    ariaLabel="AAA step role"
                    options={[
                      { value: 'arrange', label: 'Arrange' },
                      { value: 'act', label: 'Request' },
                      { value: 'assert', label: 'Assert' },
                      { value: 'arrange_act', label: 'Arrange + Request' },
                      { value: 'act_assert', label: 'HTTP Request + Assert' },
                    ]}
                  />
                </div>

                {node.type === 'http_act' && (
                  <>
                    <div className="space-y-1.5">
                      <label
                        htmlFor="vk-node-timeout"
                        className="text-[12px] font-semibold"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        Timeout (ms)
                      </label>
                      <input
                        id="vk-node-timeout"
                        type="number"
                        min={100}
                        step={100}
                        value={timeoutMs}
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
                    </div>

                    <label className="flex items-center justify-between text-[12px]">
                      <span style={{ color: 'var(--text)' }}>Follow redirects</span>
                      <input
                        type="checkbox"
                        checked={node.config?.follow_redirects !== false}
                        onChange={(e) => updateConfig({ follow_redirects: e.target.checked })}
                      />
                    </label>
                  </>
                )}
              </div>
            </details>

            <details className="vk-inspector-section">
              <summary>
                <span>Node metadata</span>
                <span className="vk-inspector-section-meta">Read-only</span>
              </summary>
              <div className="vk-inspector-section-content">
                <div className="text-[11px]" style={{ color: 'var(--text-faint)' }}>
                  Internal ID: <code className="font-mono">{node.id}</code>
                </div>
              </div>
            </details>
          </div>
        )}
      </div>
    </div>
  );
}
