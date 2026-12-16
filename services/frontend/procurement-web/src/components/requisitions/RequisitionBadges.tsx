import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import type { OverdueAlert } from '../../utils/overdue';

/** Overdue at its current step (ADMIN's thresholds, Settings > Overdue alerts). */
export const OverdueBadge: React.FC<{ alert?: OverdueAlert }> = ({ alert }) => {
  const { t } = useLanguage();
  if (!alert) return null;
  const label =
    alert.hours >= 24
      ? t('reviewList.overdueDays', { days: Math.floor(alert.hours / 24) })
      : t('reviewList.overdueHours', { hours: alert.hours });
  return (
    <span
      title={`${alert.title} (${alert.hours}h)`}
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300 border border-rose-300 dark:border-rose-800"
    >
      <AlertTriangle className="w-3 h-3" /> {label}
    </span>
  );
};

/** One figure of the summary row: label and value on one line, what it counts in the tooltip. */
export const Figure: React.FC<{ label: string; value: React.ReactNode; hint?: string }> = ({ label, value, hint }) => (
  <div className="inline-flex items-baseline gap-1.5" title={hint}>
    <dt className="text-slate-500 dark:text-slate-400">{label}</dt>
    <dd className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">{value}</dd>
  </div>
);
