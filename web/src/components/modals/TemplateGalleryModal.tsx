import { useEffect, useMemo, useState } from 'react';
import { LayoutTemplate, RefreshCw, Search, X } from 'lucide-react';
import { api } from '../../api';
import type { FlowTemplate } from '../../types';

interface TemplateGalleryModalProps {
  open: boolean;
  onSelect: (template: FlowTemplate) => void;
  onClose: () => void;
}

export function TemplateGalleryModal({ open, onSelect, onClose }: TemplateGalleryModalProps) {
  const [templates, setTemplates] = useState<FlowTemplate[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string>('All');

  const fetchTemplates = () => {
    setLoading(true);
    setError(null);
    void api
      .listTemplates()
      .then((list) => {
        setTemplates(list);
        setLoading(false);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      });
  };

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setCategory('All');
    if (templates.length === 0) {
      fetchTemplates();
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const categories = useMemo(() => {
    const distinct = Array.from(new Set(templates.map((t) => t.category)));
    return ['All', ...distinct];
  }, [templates]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return templates.filter((t) => {
      if (category !== 'All' && t.category !== category) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.tags.some((tag) => tag.toLowerCase().includes(q))
      );
    });
  }, [templates, category, query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 flex items-center justify-center p-4"
      style={{ zIndex: 'var(--z-modal)', background: 'var(--backdrop)' }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Flow templates gallery"
    >
      <div
        className="flex max-h-[82vh] w-full max-w-2xl flex-col overflow-hidden border"
        style={{
          background: 'var(--surface-1)',
          borderColor: 'var(--border-strong)',
          borderRadius: 'var(--radius-panel)',
          boxShadow: 'var(--shadow-float)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between border-b px-4 py-3"
          style={{ borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-2">
            <LayoutTemplate className="h-4 w-4" style={{ color: 'var(--accent)' }} />
            <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text)' }}>
              Flow templates
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close templates gallery"
            className="inline-flex h-7 w-7 items-center justify-center"
            style={{ color: 'var(--text-muted)', borderRadius: 'var(--radius-chip)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Search & Category Filter */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5"
          style={{ borderColor: 'var(--border)', background: 'var(--surface-1)' }}
        >
          <div
            className="flex min-w-[200px] flex-1 items-center gap-2 border px-2.5"
            style={{
              height: 'var(--control-h-sm)',
              background: 'var(--surface-2)',
              borderColor: 'var(--border)',
              borderRadius: 'var(--radius-control)',
            }}
          >
            <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-faint)' }} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search templates..."
              aria-label="Search templates"
              className="w-full bg-transparent text-[12px] focus:outline-none"
              style={{ color: 'var(--text)' }}
            />
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {categories.map((cat) => {
              const active = category === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className="px-2.5 py-1 text-[11px] font-medium transition-colors"
                  style={{
                    background: active ? 'var(--accent-soft)' : 'var(--surface-2)',
                    color: active ? 'var(--accent)' : 'var(--text-muted)',
                    borderRadius: 'var(--radius-chip)',
                  }}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
          {loading && (
            <div className="space-y-2">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-20 animate-pulse border"
                  style={{
                    background: 'var(--surface-2)',
                    borderColor: 'var(--border)',
                    borderRadius: 'var(--radius-control)',
                  }}
                />
              ))}
            </div>
          )}

          {!loading && error && (
            <div
              className="flex items-center justify-between border p-3 text-[12px]"
              style={{
                background: 'var(--fail-soft)',
                borderColor: 'var(--fail)',
                color: 'var(--fail-strong)',
                borderRadius: 'var(--radius-control)',
              }}
            >
              <span>Failed to load templates: {error}</span>
              <button
                type="button"
                onClick={fetchTemplates}
                className="inline-flex items-center gap-1 px-2 py-1 font-medium"
                style={{ background: 'var(--surface-1)', borderRadius: 'var(--radius-chip)' }}
              >
                <RefreshCw className="h-3 w-3" /> Retry
              </button>
            </div>
          )}

          {!loading && !error && filtered.length === 0 && (
            <div className="py-8 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
              No templates match "{query}".
            </div>
          )}

          {!loading &&
            !error &&
            filtered.map((tpl) => (
              <div
                key={tpl.id}
                className="flex items-start justify-between gap-4 border p-3.5"
                style={{
                  background: 'var(--surface-1)',
                  borderColor: 'var(--border)',
                  borderRadius: 'var(--radius-control)',
                }}
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[13px] font-semibold" style={{ color: 'var(--text)' }}>
                      {tpl.name}
                    </span>
                    <span
                      className="px-1.5 py-0.5 text-[11px] font-medium"
                      style={{
                        background: 'var(--surface-2)',
                        color: 'var(--text-muted)',
                        borderRadius: 'var(--radius-chip)',
                      }}
                    >
                      {tpl.category}
                    </span>
                  </div>
                  <p className="text-[12px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                    {tpl.description}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {tpl.tags.map((tag) => (
                      <span
                        key={tag}
                        className="px-1.5 py-0.5 font-mono text-[10px]"
                        style={{
                          background: 'var(--surface-2)',
                          color: 'var(--text-faint)',
                          borderRadius: 'var(--radius-chip)',
                        }}
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onSelect(tpl)}
                  className="shrink-0 px-3 py-1.5 text-[12px] font-semibold transition-colors"
                  style={{
                    background: 'var(--accent)',
                    color: 'var(--accent-fg)',
                    borderRadius: 'var(--radius-control)',
                  }}
                >
                  Use template
                </button>
              </div>
            ))}
        </div>
      </div>
    </div>
  );
}
