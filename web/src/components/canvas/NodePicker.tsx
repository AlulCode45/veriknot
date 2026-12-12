import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { NODE_CATALOG, type NodeTypeMeta } from '../../lib/nodeMeta';
import { StepGlyph } from '../ui/VeriKnotGlyphs';

interface NodePickerProps {
  open: boolean;
  title?: string;
  onSelect: (meta: NodeTypeMeta) => void;
  onClose: () => void;
}

export function NodePicker({ open, title = 'Add step', onSelect, onClose }: NodePickerProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return NODE_CATALOG;
    return NODE_CATALOG.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q) ||
        item.shortDescription.toLowerCase().includes(q)
    );
  }, [query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 flex items-center justify-center"
      style={{ zIndex: 'var(--z-modal)', background: 'var(--backdrop)' }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="vk-node-picker w-full max-w-md overflow-hidden border"
        style={{
          background: 'var(--surface-1)',
          borderColor: 'var(--border-strong)',
          borderRadius: 'var(--radius-panel)',
          boxShadow: 'var(--shadow-float)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="vk-node-picker-header flex items-center justify-between border-b px-3.5 py-2.5"
          style={{ borderColor: 'var(--border)' }}
        >
          <span className="text-[13px] font-semibold" style={{ color: 'var(--text)' }}>
            {title}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close node picker"
            className="p-1"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b px-3 py-2" style={{ borderColor: 'var(--border)' }}>
          <div
            className="flex items-center gap-2 border px-2.5"
            style={{
              height: 'var(--control-h)',
              background: 'var(--surface-2)',
              borderColor: 'var(--border)',
              borderRadius: 'var(--radius-control)',
            }}
          >
            <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--text-faint)' }} />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') onClose();
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setActiveIndex((i) => Math.min(i + 1, Math.max(0, filtered.length - 1)));
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setActiveIndex((i) => Math.max(i - 1, 0));
                }
                if (e.key === 'Enter' && filtered[activeIndex]) {
                  e.preventDefault();
                  onSelect(filtered[activeIndex]);
                  onClose();
                }
              }}
              placeholder="Search step types..."
              className="w-full bg-transparent text-[13px] focus:outline-none"
              style={{ color: 'var(--text)' }}
            />
          </div>
        </div>

        <div className="max-h-72 space-y-1 overflow-y-auto p-2">
          {filtered.map((item, idx) => {
            const selected = idx === activeIndex;
            const typeColor =
              item.group === 'Arrange'
                ? 'var(--node-arrange)'
                : item.group === 'Assert'
                  ? 'var(--node-assert)'
                  : 'var(--node-request)';
            const typeColorSoft =
              item.group === 'Arrange'
                ? 'var(--node-arrange-soft)'
                : item.group === 'Assert'
                  ? 'var(--node-assert-soft)'
                  : 'var(--node-request-soft)';
            return (
              <button
                key={item.type}
                type="button"
                aria-current={selected ? 'true' : undefined}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => {
                  onSelect(item);
                  onClose();
                }}
                className={`vk-node-picker-option flex w-full items-center gap-3 px-2.5 py-2 text-left transition-colors${selected ? ' is-active' : ''}`}
                style={{
                  background: selected ? 'var(--surface-2)' : 'transparent',
                  borderRadius: 'var(--radius-control)',
                }}
              >
                <div
                  className="flex h-9 w-9 shrink-0 items-center justify-center"
                  style={{
                    background: typeColorSoft,
                    color: typeColor,
                    borderRadius: 8,
                  }}
                >
                  <StepGlyph type={item.type} className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] font-semibold" style={{ color: 'var(--text)' }}>
                      {item.label}
                    </span>
                    <span className="text-[11px]" style={{ color: 'var(--text-faint)' }}>
                      {item.group}
                    </span>
                  </div>
                  <div className="truncate text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    {item.shortDescription}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
