import React from 'react';

export interface TabDef<T extends string> {
  id: T;
  label: string;
  icon?: React.ReactNode;
  count?: number;
  /** Shown after the label, e.g. a lock for a read-only tab. */
  trailing?: React.ReactNode;
  /** On screens under 1440 px a tab that is not selected shows only its icon (its name on hover). */
  compact?: boolean;
  /** Shown greyed and not selectable (a tab that comes later); `title` says why. */
  disabled?: boolean;
  title?: string;
}

/**
 * The app's one tab strip.
 * - underline (default): the tabs of a screen's content.
 * - segmented: a compact switcher above them (groups of tabs, perspectives, drawer sections).
 */
export function Tabs<T extends string>({
  tabs,
  active,
  onChange,
  variant = 'underline',
  ariaLabel,
  showZeroCount = false,
  actions,
}: {
  tabs: TabDef<T>[];
  active: T;
  onChange: (id: T) => void;
  variant?: 'underline' | 'segmented';
  ariaLabel?: string;
  showZeroCount?: boolean;
  /** Underline only: the screen's toolbar, on the tab line at the right. */
  actions?: React.ReactNode;
}) {
  const segmented = variant === 'segmented';
  const withActions = !segmented && actions !== undefined;
  // overflow-x alone turns overflow-y to auto as well: a tab one pixel taller than the bar then
  // shows a stray vertical scrollbar, so the bar scrolls sideways only.
  const nav = (
    <nav
      role="tablist"
      aria-label={ariaLabel}
      className={
        segmented
          ? 'flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 w-fit max-w-full overflow-x-auto'
          : withActions
            ? 'flex gap-1 -mb-px overflow-x-auto overflow-y-hidden'
            : 'flex gap-1 border-b border-slate-200 dark:border-slate-800 overflow-x-auto overflow-y-hidden'
      }
    >
      {tabs.map((t) => {
        const selected = active === t.id;
        const className = segmented
          ? `px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 ${
              selected
                ? 'bg-surface dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`
          : `px-4 py-2 text-xs font-semibold border-b-2 inline-flex items-center gap-1.5 whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 focus-visible:ring-inset ${
              selected
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`;
        // Only a tab with an icon can fold; the selected one keeps its name, so the screen is named.
        const folds = !!t.compact && !!t.icon && !selected;
        return (
          <React.Fragment key={t.id}>
            <button
              type="button"
              role="tab"
              aria-selected={selected}
              aria-label={folds ? t.label : undefined}
              title={t.title ?? (folds ? t.label : undefined)}
              disabled={t.disabled}
              onClick={() => onChange(t.id)}
              className={`${className} disabled:opacity-50 disabled:cursor-not-allowed`}
            >
              {t.icon}
              {folds ? <span className="hidden min-[1440px]:inline">{t.label}</span> : t.label}
              {t.count !== undefined && (t.count > 0 || showZeroCount) && (
                <span className="px-1.5 rounded-full text-[10px] font-mono font-bold bg-slate-200/70 dark:bg-slate-700">{t.count}</span>
              )}
              {t.trailing}
            </button>
          </React.Fragment>
        );
      })}
    </nav>
  );
  if (!withActions) return nav;
  return (
    <div className="flex flex-wrap items-end gap-2 border-b border-slate-200 dark:border-slate-800">
      {nav}
      <div className="ml-auto flex flex-wrap items-center gap-2 pb-1.5 text-xs">{actions}</div>
    </div>
  );
}

/** Shown when the current role may only read a screen. */
export const ReadOnlyNotice: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs text-slate-600 dark:text-slate-300">{children}</div>
);
