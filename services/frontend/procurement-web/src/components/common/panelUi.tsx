import React from 'react';

/** Class names shared by the Settings > Items panels (frontend-ui.md building blocks). */
export const CARD = 'bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-sm';
export const BTN_PRIMARY =
  'px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50';
export const BTN_SECONDARY =
  'px-3 py-1.5 rounded-lg text-xs font-bold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50';
export const BTN_DANGER =
  'px-3 py-1.5 rounded-lg text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-50';
export const INPUT =
  'h-8 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20';
export const TH =
  'px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800';
export const TD = 'px-3 py-1.5 text-xs text-slate-700 dark:text-slate-300 align-middle';

const TONE = {
  error: 'border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300',
  success: 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300',
  warning: 'border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300',
};

export const Message: React.FC<{ tone: keyof typeof TONE; children: React.ReactNode; onClose?: () => void; closeLabel?: string }> = ({
  tone,
  children,
  onClose,
  closeLabel,
}) => (
  <div role={tone === 'error' ? 'alert' : 'status'} className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${TONE[tone]}`}>
    <div className="flex-1">{children}</div>
    {onClose && (
      <button type="button" onClick={onClose} aria-label={closeLabel} className="font-bold opacity-70 hover:opacity-100">
        ×
      </button>
    )}
  </div>
);

const PILL = {
  neutral: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300',
  success: 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300',
  warning: 'bg-amber-50 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300',
  danger: 'bg-rose-50 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300',
};

/** A small state label for dense tables (one per row). */
export const Pill: React.FC<{ tone: keyof typeof PILL; title?: string; children: React.ReactNode }> = ({ tone, title, children }) => (
  <span title={title} className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${PILL[tone]}`}>
    {children}
  </span>
);

/** A figure with its caption, for the summary row of a panel. */
export const Stat: React.FC<{ label: string; value: number; tone?: 'neutral' | 'warning' | 'danger' | 'success' }> = ({
  label,
  value,
  tone = 'neutral',
}) => {
  const colour = {
    neutral: 'text-slate-900 dark:text-slate-100',
    success: 'text-emerald-700 dark:text-emerald-400',
    warning: 'text-amber-700 dark:text-amber-400',
    danger: 'text-rose-700 dark:text-rose-400',
  }[tone];
  return (
    <div className="px-4 py-3">
      <div className={`text-xl font-bold font-mono tabular-nums ${colour}`}>{value.toLocaleString('en-US')}</div>
      <div className="text-[11px] text-slate-500 dark:text-slate-400">{label}</div>
    </div>
  );
};
