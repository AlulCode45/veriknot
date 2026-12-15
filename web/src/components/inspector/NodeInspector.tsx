import { useEffect, useRef, useState } from 'react';
import { Maximize2, Plus, Trash2, X } from 'lucide-react';
import { ASSERTION_META, getNodeMeta, getNodeTypeLabel } from '../../lib/nodeMeta';
import type { AaaRole, AssertionRule, NodeExecutionResult, NodeSpec } from '../../types';
import { CustomSelect } from '../ui/CustomSelect';
import { AssertionCard } from './AssertionCard';
import { BrowserNodeEditor } from './nodes/BrowserNodeEditor';
import { AdapterNodeEditor, CliNodeEditor } from './nodes/CliAdapterNodeEditor';
import { DelayNodeEditor, SubflowNodeEditor } from './nodes/ControlNodeEditor';
import { GraphqlNodeEditor, WsNodeEditor } from './nodes/GraphqlWsNodeEditor';
import { HttpNodeEditor } from './nodes/HttpNodeEditor';
import { DnsNodeEditor, TcpNodeEditor, TlsNodeEditor } from './nodes/NetworkNodeEditor';

interface NodeInspectorProps {
  node: NodeSpec;
  flowVars: Record<string, string>;
  runResult?: NodeExecutionResult;
  onChange: (updated: NodeSpec) => void;
  onExpand?: () => void;
  onClose?: () => void;
}

const REQUEST_TAB_LABELS: Record<string, string> = {
  cli_act: 'Command',
  adapter_act: 'Adapter',
  graphql_act: 'GraphQL',
  ws_act: 'WebSocket',
  browser_act: 'Browser',
  tcp_act: 'TCP',
  dns_act: 'DNS',
  tls_act: 'TLS',
  delay: 'Delay',
  subflow: 'Subflow',
};

export function NodeInspector({
  node,
  flowVars,
  runResult,
  onChange,
  onExpand,
  onClose,
}: NodeInspectorProps) {
  const meta = getNodeMeta(node);
  const Icon = meta.Icon;

  const [tab, setTab] = useState<'arrange' | 'request' | 'assert' | 'settings'>(
    node.type === 'arrange' ? 'arrange' : node.type === 'assert' ? 'assert' : 'request'
  );
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState(node.name || node.id);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const addMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setNameDraft(node.name || node.id);
    if (node.type === 'arrange') setTab('arrange');
    else if (node.type === 'assert') setTab('assert');
    else setTab('request');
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

  const replaceConfig = (nextConfig: Record<string, unknown>) => {
    onChange({ ...node, config: nextConfig });
  };

  const commitName = () => {
    setRenaming(false);
    const trimmed = nameDraft.trim();
    if (trimmed) onChange({ ...node, name: trimmed });
    else setNameDraft(node.name || node.id);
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

  const timeoutMs = Number(node.config?.timeout_ms ?? 15000);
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
          { id: 'request', label: REQUEST_TAB_LABELS[node.type] ?? 'Request' },
          { id: 'assert', label: 'Assert', count: assertions.length || undefined },
          { id: 'settings', label: 'Settings' },
        ];

  const editorProps = { node, flowVars, updateConfig };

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
            <Icon className="h-4 w-4" />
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
                {varEntries.length === 0 ? 'None configured' : `${varEntries.length} configured`}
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
              {node.type === 'http_act' && (
                <HttpNodeEditor {...editorProps} onReplaceConfig={replaceConfig} />
              )}
              {node.type === 'cli_act' && <CliNodeEditor {...editorProps} />}
              {node.type === 'adapter_act' && <AdapterNodeEditor {...editorProps} />}
              {node.type === 'browser_act' && <BrowserNodeEditor {...editorProps} />}
              {node.type === 'graphql_act' && <GraphqlNodeEditor {...editorProps} />}
              {node.type === 'ws_act' && <WsNodeEditor {...editorProps} />}
              {node.type === 'tcp_act' && <TcpNodeEditor {...editorProps} />}
              {node.type === 'dns_act' && <DnsNodeEditor {...editorProps} />}
              {node.type === 'tls_act' && <TlsNodeEditor {...editorProps} />}
              {node.type === 'delay' && <DelayNodeEditor {...editorProps} />}
              {node.type === 'subflow' && <SubflowNodeEditor {...editorProps} />}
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

                <label className="flex items-center justify-between gap-2 text-[12px]">
                  <div>
                    <div style={{ color: 'var(--text)' }}>Teardown / Finally step</div>
                    <div className="text-[11px]" style={{ color: 'var(--text-faint)' }}>
                      Always runs at the end, even if an earlier step fails
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(node.teardown)}
                    onChange={(e) =>
                      onChange({ ...node, teardown: e.target.checked ? true : undefined })
                    }
                  />
                </label>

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
