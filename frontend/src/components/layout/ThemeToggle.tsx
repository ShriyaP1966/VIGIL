import React from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { THEME_LABEL, nextTheme, useTheme } from '../../theme/theme';

/** Top-bar button that cycles System -> Light -> Dark. The full three-way choice is also in Settings. */
export const ThemeToggle: React.FC = () => {
  const { choice, resolved, setTheme } = useTheme();
  const Icon = choice === 'system' ? Monitor : choice === 'light' ? Sun : Moon;
  const next = nextTheme(choice);
  const label = `Theme: ${THEME_LABEL[choice]}${choice === 'system' ? ` (${resolved})` : ''}. Switch to ${THEME_LABEL[next]}.`;
  return (
    <button
      type="button"
      onClick={() => setTheme(next)}
      aria-label={label}
      title={label}
      data-testid="theme-toggle"
      className="shrink-0 flex items-center gap-1.5 p-2 rounded-md border border-border-strong bg-bg-card text-text-secondary hover:text-text-primary hover:bg-bg-elevated transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-primary"
    >
      <Icon className="w-4 h-4" aria-hidden="true" />
      <span className="hidden xl:inline font-mono text-[11px] uppercase tracking-wider">{THEME_LABEL[choice]}</span>
    </button>
  );
};
