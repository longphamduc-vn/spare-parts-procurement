import React from 'react';

interface MetricCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  icon: React.ReactNode;
}

/** One figure of the Operations dashboard. */
export const MetricCard: React.FC<MetricCardProps> = ({ title, value, subtitle, icon }) => (
  <div className="bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-sm p-4">
    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
      <span className="font-semibold">{title}</span>
      <span className="text-slate-500 dark:text-slate-400">{icon}</span>
    </div>
    <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">{value}</div>
    {subtitle && <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 truncate" title={subtitle}>{subtitle}</p>}
  </div>
);
