import { useEffect, useState } from 'react';
import { AlertCircle, Plus, Trash2 } from 'lucide-react';
import { interpolatePreview, TemplateInput } from '../TemplateInput';
import type { NodeEditorProps } from './types';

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

interface HttpNodeEditorProps extends NodeEditorProps {
  onReplaceConfig: (nextConfig: Record<string, unknown>) => void;
}

export function HttpNodeEditor({
  node,
  flowVars,
  updateConfig,
  onReplaceConfig,
}: HttpNodeEditorProps) {
  const [bodyMode, setBodyMode] = useState<'json' | 'text'>(
    typeof node.config?.body_raw === 'string' ? 'text' : 'json'
  );
  const [bodyDraft, setBodyDraft] = useState('');
  const [jsonError, setJsonError] = useState<string | null>(null);

  useEffect(() => {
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
  }, [node.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const method = String(node.config?.method ?? 'GET');
  const url = String(node.config?.url ?? '');
  const urlInvalid = !isValidHttpEndpoint(url, flowVars);
  const requestBodyCount = countBodyItems(bodyDraft, bodyMode);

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
      onReplaceConfig(next);
      return;
    }
    if (bodyMode === 'text') {
      const next: Record<string, unknown> = { ...node.config, body_raw: raw };
      delete next.body_json;
      setJsonError(null);
      onReplaceConfig(next);
      return;
    }
    try {
      const parsed = JSON.parse(trimmed);
      const next: Record<string, unknown> = { ...node.config, body_json: parsed };
      delete next.body_raw;
      setJsonError(null);
      onReplaceConfig(next);
    } catch (e) {
      setJsonError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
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
                  borderColor: active ? `var(--method-${m.toLowerCase()})` : 'transparent',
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
            <AlertCircle className="h-3.5 w-3.5" />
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
  );
}
