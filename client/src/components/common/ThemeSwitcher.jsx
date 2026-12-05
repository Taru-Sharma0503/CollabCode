import React from 'react';
import { Monitor, Sun, Moon } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';

const OPTIONS = [
  { id: 'system', label: 'System', icon: Monitor },
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'dark', label: 'Dark', icon: Moon }
];

/**
 * variant="segmented" — three-way System / Light / Dark control (menus, settings)
 * variant="icon"      — single button that cycles the preference (public pages)
 */
export default function ThemeSwitcher({ variant = 'segmented', showLabels = true, className = '' }) {
  const { preference, theme, setPreference } = useTheme();

  if (variant === 'icon') {
    const order = ['system', 'light', 'dark'];
    const next = order[(order.indexOf(preference) + 1) % order.length];
    const current = OPTIONS.find((o) => o.id === preference) || OPTIONS[0];
    const nextLabel = OPTIONS.find((o) => o.id === next).label.toLowerCase();
    const Icon = current.icon;
    return (
      <button
        type="button"
        onClick={() => setPreference(next)}
        className={`inline-flex items-center justify-center w-8 h-8 rounded-[3px] text-text-muted hover:text-text-main hover:bg-bg-raised transition-colors ${className}`}
        title={`Appearance: ${current.label.toLowerCase()}${preference === 'system' ? ` (${theme})` : ''} — switch to ${nextLabel}`}
        aria-label={`Appearance: ${current.label}. Switch to ${nextLabel}.`}
      >
        <Icon className="w-4 h-4" strokeWidth={1.75} />
      </button>
    );
  }

  return (
    <div
      role="radiogroup"
      aria-label="Appearance"
      className={`inline-flex items-center p-0.5 rounded-[3px] border border-border bg-bg-main ${className}`}
    >
      {OPTIONS.map(({ id, label, icon: Icon }) => {
        const active = preference === id;
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => setPreference(id)}
            title={label}
            className={`inline-flex items-center justify-center gap-1.5 h-7 rounded-[2px] text-xs transition-colors ${
              showLabels ? 'px-2.5' : 'w-8'
            } ${active ? 'bg-bg-raised text-text-main' : 'text-text-faint hover:text-text-main'}`}
          >
            <Icon className="w-3.5 h-3.5" strokeWidth={1.75} />
            {showLabels ? label : <span className="sr-only">{label}</span>}
          </button>
        );
      })}
    </div>
  );
}
