import React from 'react';

const ACTIVE = {
  blue: 'border-blue-400 bg-blue-50/70 dark:bg-blue-950/30 dark:border-blue-800',
  amber: 'border-amber-400 bg-amber-50/70 dark:bg-amber-950/30 dark:border-amber-800',
  rose: 'border-rose-400 bg-rose-50/70 dark:bg-rose-950/30 dark:border-rose-800',
} as const;
const IDLE = 'border-slate-200 dark:border-slate-800 bg-surface dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/40';

interface Props {
  label: React.ReactNode;
  value: React.ReactNode;
  /** Pressed: the list is filtered by this figure. */
  active: boolean;
  tone: keyof typeof ACTIVE;
  /** Text colour of the label and the value. */
  labelClass?: string;
  valueClass?: string;
  onClick: () => void;
}

/** A figure that filters the list it sums up when clicked. */
export const KpiTile: React.FC<Props> = ({
  label,
  value,
  active,
  tone,
  labelClass = 'text-slate-500 dark:text-slate-400',
  valueClass = 'text-slate-900 dark:text-slate-100',
  onClick,
}) => (
  <button
    type="button"
    aria-pressed={active}
    onClick={onClick}
    className={`p-3 rounded-xl border text-left transition-colors ${active ? ACTIVE[tone] : IDLE}`}
  >
    <div className={`text-[10px] font-bold uppercase tracking-wider flex items-center gap-1 ${labelClass}`}>{label}</div>
    <div className={`text-xl font-bold font-mono mt-0.5 ${valueClass}`}>{value}</div>
  </button>
);
