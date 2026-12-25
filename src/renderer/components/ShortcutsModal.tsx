import React, { useEffect, useMemo, useRef } from 'react';
import { Keyboard, Search, X } from 'lucide-react';
import {
  KEYBOARD_SHORTCUTS,
  SHORTCUT_CATEGORIES,
  ShortcutDefinition,
  filterShortcuts,
} from '@shared/shortcuts';

interface ShortcutsModalProps {
  query: string;
  onQueryChange: (query: string) => void;
  onClose: () => void;
}

const KeyCombo: React.FC<{ keys: string[] }> = ({ keys }) => (
  <span className="kbd-combo">
    {keys.map((key, idx) => (
      <React.Fragment key={`${key}-${idx}`}>
        {idx > 0 && <span className="kbd-plus">+</span>}
        <kbd className="kbd">{key}</kbd>
      </React.Fragment>
    ))}
  </span>
);

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({
  query,
  onQueryChange,
  onClose,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    if (input.value) {
      input.select();
    }
  }, []);

  const filtered = useMemo(
    () => filterShortcuts(KEYBOARD_SHORTCUTS, query),
    [query]
  );

  const grouped = useMemo(() => {
    const map = new Map<string, ShortcutDefinition[]>();
    for (const cat of SHORTCUT_CATEGORIES) {
      const items = filtered.filter((s) => s.category === cat);
      if (items.length > 0) {
        map.set(cat, items);
      }
    }
    return map;
  }, [filtered]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card shortcuts-modal-card"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard Shortcuts Reference"
      >
        <div className="modal-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Keyboard size={16} style={{ color: 'var(--accent)' }} />
            Keyboard Shortcuts
          </span>
          <button className="btn btn-ghost btn-icon" onClick={onClose} title="Close (Esc)">
            <X size={16} />
          </button>
        </div>

        <div className="shortcuts-search-bar">
          <div className="shortcuts-search-input-wrap">
            <Search size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
            <input
              ref={inputRef}
              className="shortcuts-search-input"
              type="text"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder="Search shortcuts by action, description, or key (e.g. back, zoom, Ctrl+S, [ )..."
            />
            {query && (
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                style={{ width: 22, height: 22 }}
                onClick={() => {
                  onQueryChange('');
                  inputRef.current?.focus();
                }}
                title="Clear search"
              >
                <X size={13} />
              </button>
            )}
          </div>
          <span className="shortcuts-match-count">
            {filtered.length} / {KEYBOARD_SHORTCUTS.length}
          </span>
        </div>

        <div className="shortcuts-modal-list">
          {filtered.length === 0 ? (
            <div className="shortcuts-empty">
              <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                No matching shortcuts found
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Try searching by description (e.g. &ldquo;forward&rdquo;, &ldquo;mute&rdquo;, &ldquo;zoom&rdquo;) or key (e.g. &ldquo;Ctrl+Z&rdquo;, &ldquo;Arrow&rdquo;, &ldquo;Space&rdquo;).
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  onQueryChange('');
                  inputRef.current?.focus();
                }}
              >
                Clear search
              </button>
            </div>
          ) : (
            Array.from(grouped.entries()).map(([category, items]) => (
              <div key={category} className="shortcuts-category">
                <div className="shortcuts-category-title">{category}</div>
                <div className="shortcuts-rows">
                  {items.map((item) => (
                    <div key={item.id} className="shortcut-row">
                      <div className="shortcut-info">
                        <div className="shortcut-title">{item.title}</div>
                        <div className="shortcut-desc">{item.description}</div>
                      </div>
                      <div className="shortcut-keys">
                        <KeyCombo keys={item.keys} />
                        {item.altKeys && (
                          <>
                            <span className="kbd-or">or</span>
                            <KeyCombo keys={item.altKeys} />
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="modal-footer" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
            Single-key shortcuts work whenever you are not typing in a text field.
          </span>
          <button className="btn btn-primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
