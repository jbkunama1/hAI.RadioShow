import React, { useState, useRef, useEffect } from 'react';
import { Palette, Check, ChevronDown } from 'lucide-react';
import { STUDIO_THEMES, ThemeId, getThemeById } from '../themes';

interface ThemeSwitcherProps {
  themeId: ThemeId;
  onChange: (themeId: ThemeId) => void;
  align?: 'left' | 'right';
  compact?: boolean;
}

export function ThemeSwitcher({
  themeId,
  onChange,
  align = 'right',
  compact = false,
}: ThemeSwitcherProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const activeTheme = getThemeById(themeId);

  useEffect(() => {
    if (!open) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Studio theme: ${activeTheme.name}`}
        className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-[var(--text-primary)] transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
      >
        <span className="flex items-center -space-x-1 shrink-0" aria-hidden="true">
          {activeTheme.swatches.map((hex, i) => (
            <span
              key={i}
              className="w-3 h-3 rounded-full border border-[var(--border-strong)]"
              style={{ backgroundColor: hex }}
            />
          ))}
        </span>
        {!compact && (
          <span className="text-xs font-semibold tracking-tight whitespace-nowrap">
            {activeTheme.name}
          </span>
        )}
        <ChevronDown
          className={`w-3.5 h-3.5 text-[var(--text-muted)] transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Choose studio theme"
          className={`absolute mt-2 w-72 rounded-2xl bg-[var(--bg-surface-strong)] border border-[var(--border-strong)] shadow-2xl backdrop-blur-2xl p-2 z-50 ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          <div className="flex items-center gap-2 px-2.5 py-2 border-b border-[var(--border-subtle)] mb-1.5">
            <Palette className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
            <span className="text-xs font-semibold text-[var(--text-secondary)]">
              Studio Themes
            </span>
          </div>

          <div className="space-y-1">
            {STUDIO_THEMES.map((theme) => {
              const isSelected = theme.id === themeId;
              return (
                <button
                  key={theme.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    onChange(theme.id);
                    setOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-xl text-left transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] ${
                    isSelected
                      ? 'bg-[var(--bg-surface-hover)] border border-[var(--border-strong)]'
                      : 'border border-transparent hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <div
                    className="w-9 h-9 rounded-lg border border-[var(--border-strong)] shrink-0 relative overflow-hidden flex items-end justify-end p-1"
                    style={{ backgroundColor: theme.swatches[0] }}
                    aria-hidden="true"
                  >
                    <div
                      className="w-3 h-3 rounded-full mr-0.5"
                      style={{ backgroundColor: theme.swatches[1] }}
                    />
                    <div
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: theme.swatches[2] }}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                        {theme.name}
                      </span>
                      {isSelected && (
                        <Check className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
                      )}
                    </div>
                    <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                      {theme.tagline}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
