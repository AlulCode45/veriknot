import { useEffect, useMemo, useRef, useState } from 'react';
import { Command, CornerDownLeft, Search } from 'lucide-react';

export interface PaletteAction {
  id: string;
  label: string;
  category: string;
  shortcut?: string;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  actions: PaletteAction[];
}

export function CommandPalette({ open, onClose, actions }: CommandPaletteProps) {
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
    if (!q) return actions;
    return actions.filter(
      (a) => a.label.toLowerCase().includes(q) || a.category.toLowerCase().includes(q)
    );
  }, [actions, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 flex items-start justify-center pt-[14vh]"
      style={{ zIndex: 'var(--vk-z-palette)', background: 'rgba(0, 0, 0, 0.5)' }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
    >
      <div
        className="w-full max-w-lg overflow-hidden border"
        style={{
          background: 'var(--vk-bg-panel)',
          borderColor: 'var(--vk-border-strong)',
          borderRadius: 'var(--vk-radius-md)',
          boxShadow: 'var(--vk-shadow-popover)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center gap-2 border-b px-3 py-2.5"
          style={{ borderColor: 'var(--vk-border)' }}
        >
          <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--vk-text-muted)' }} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIndex((i) => Math.min(i + 1, Math.max(0, filtered.length - 1)));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIndex((i) => Math.max(i - 1, 0));
              } else if (e.key === 'Enter' && filtered[activeIndex]) {
                e.preventDefault();
                filtered[activeIndex].run();
                onClose();
              }
            }}
            placeholder="Type a command or flow name..."
            className="w-full bg-transparent text-xs focus:outline-none"
            style={{ color: 'var(--vk-text-primary)' }}
          />
          <kbd
            className="border px-1.5 py-0.5 font-mono text-[10px]"
            style={{
              borderColor: 'var(--vk-border)',
              color: 'var(--vk-text-muted)',
              borderRadius: 'var(--vk-radius-sm)',
            }}
          >
            ESC
          </kbd>
        </div>

        <div className="max-h-72 overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <div className="px-3 py-6 text-center text-xs" style={{ color: 'var(--vk-text-muted)' }}>
              No matching commands.
            </div>
          ) : (
            filtered.map((action, idx) => {
              const selected = idx === activeIndex;
              return (
                <button
                  key={action.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    action.run();
                    onClose();
                  }}
                  className="flex w-full items-center justify-between px-2.5 py-2 text-left text-xs"
                  style={{
                    borderRadius: 'var(--vk-radius-sm)',
                    background: selected ? 'var(--vk-bg-hover)' : 'transparent',
                    color: 'var(--vk-text-primary)',
                  }}
                >
                  <div className="flex items-center gap-2">
                    <Command className="h-3 w-3" style={{ color: 'var(--vk-accent)' }} />
                    <span
                      className="font-mono text-[10px] uppercase"
                      style={{ color: 'var(--vk-text-muted)' }}
                    >
                      {action.category}
                    </span>
                    <span>{action.label}</span>
                  </div>
                  {action.shortcut ? (
                    <kbd
                      className="font-mono text-[10px]"
                      style={{ color: 'var(--vk-text-muted)' }}
                    >
                      {action.shortcut}
                    </kbd>
                  ) : selected ? (
                    <CornerDownLeft className="h-3 w-3" style={{ color: 'var(--vk-text-muted)' }} />
                  ) : null}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
