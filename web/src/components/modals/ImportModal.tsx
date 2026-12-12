import { useEffect, useState } from 'react';
import { FileUp, X } from 'lucide-react';
import { api } from '../../api';
import type { ImportFlowResponse } from '../../types';
import { StatusGlyph } from '../ui/VeriKnotGlyphs';

interface ImportModalProps {
  open: boolean;
  onImported: (result: ImportFlowResponse) => void;
  onClose: () => void;
}

const SAMPLE_CURL = `curl -X POST https://httpbin.org/anything/login \\
  -H "Content-Type: application/json" \\
  -d '{"email":"dev@veriknot.io"}'`;

const SAMPLE_OPENAPI = `openapi: 3.0.3
info:
  title: Sample Service API
servers:
  - url: https://httpbin.org
paths:
  /status/200:
    get:
      summary: Health Check
      responses:
        "200":
          description: OK
  /anything/echo:
    post:
      summary: Echo Payload
      requestBody:
        content:
          application/json:
            example:
              service: veriknot
      responses:
        "200":
          description: Echoed`;

export function ImportModal({ open, onImported, onClose }: ImportModalProps) {
  const [format, setFormat] = useState<'curl' | 'openapi'>('curl');
  const [content, setContent] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleImport = async () => {
    if (!content.trim()) {
      setError('Paste a cURL command or OpenAPI specification first.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.importFlow(format, content);
      onImported(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 flex items-center justify-center p-4"
      style={{ zIndex: 'var(--z-modal)', background: 'var(--backdrop)' }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Import cURL or OpenAPI"
    >
      <div
        className="flex w-full max-w-xl flex-col overflow-hidden border"
        style={{
          background: 'var(--surface-1)',
          borderColor: 'var(--border-strong)',
          borderRadius: 'var(--radius-panel)',
          boxShadow: 'var(--shadow-float)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between border-b px-4 py-3"
          style={{ borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-2">
            <FileUp className="h-4 w-4" style={{ color: 'var(--accent)' }} />
            <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text)' }}>
              Import cURL or OpenAPI
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import modal"
            className="inline-flex h-7 w-7 items-center justify-center"
            style={{ color: 'var(--text-muted)', borderRadius: 'var(--radius-chip)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <div
              className="inline-flex p-0.5 text-[12px]"
              style={{ background: 'var(--surface-2)', borderRadius: 'var(--radius-control)' }}
            >
              {(
                [
                  { id: 'curl', label: 'cURL command' },
                  { id: 'openapi', label: 'OpenAPI 3.x (YAML / JSON)' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setFormat(opt.id);
                    setError(null);
                  }}
                  className="px-2.5 py-1 font-medium"
                  style={{
                    background: format === opt.id ? 'var(--surface-1)' : 'transparent',
                    color: format === opt.id ? 'var(--text)' : 'var(--text-muted)',
                    borderRadius: 'var(--radius-chip)',
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                setContent(format === 'curl' ? SAMPLE_CURL : SAMPLE_OPENAPI);
                setError(null);
              }}
              className="text-[12px] font-medium hover:underline"
              style={{ color: 'var(--accent)' }}
            >
              Load sample
            </button>
          </div>

          <textarea
            rows={10}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            spellCheck={false}
            placeholder={
              format === 'curl'
                ? 'curl -X POST https://api.example.com/login -H "Content-Type: application/json" -d \'{"ok":true}\''
                : 'openapi: 3.0.3\ninfo:\n  title: My API\npaths:\n  /health:\n    get:\n      responses:\n        "200":\n          description: OK'
            }
            aria-label="Import source text"
            className="vk-mono w-full border p-3 text-[12px]"
            style={{
              background: 'var(--surface-2)',
              borderColor: error ? 'var(--fail)' : 'var(--border)',
              color: 'var(--text)',
              borderRadius: 'var(--radius-control)',
            }}
          />

          {error && (
            <div
              className="flex items-center gap-1.5 text-[12px]"
              style={{ color: 'var(--fail-strong)' }}
            >
              <StatusGlyph status="failed" className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <div
          className="flex items-center justify-end gap-2 border-t px-4 py-3"
          style={{ borderColor: 'var(--border)' }}
        >
          <button
            type="button"
            onClick={onClose}
            className="border px-3 py-1.5 text-[12px] font-medium"
            style={{
              background: 'var(--surface-1)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
              borderRadius: 'var(--radius-control)',
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleImport()}
            className="px-3.5 py-1.5 text-[12px] font-semibold disabled:opacity-50"
            style={{
              background: 'var(--accent)',
              color: 'var(--accent-fg)',
              borderRadius: 'var(--radius-control)',
            }}
          >
            {submitting ? 'Importing...' : 'Import flow'}
          </button>
        </div>
      </div>
    </div>
  );
}
