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
