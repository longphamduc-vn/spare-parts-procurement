import React from 'react';
import { ArrowRight, Tag } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import type { QuoteStats } from '../../utils/quoteStats';

const Metric: React.FC<{ label: string; value: string | number; hint?: string }> = ({ label, value, hint }) => (
  <div className="min-w-0">
    <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 truncate">{label}</div>
    <div className="mt-0.5 text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">{value}</div>
    {hint && <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">{hint}</div>}
  </div>
);

/** Calm summary card for quote-only requisitions (kept separate from spend and PO figures). */
export const QuoteStatsBlock: React.FC<{ stats: QuoteStats; month: string; onOpenList: () => void }> = ({ stats, month, onOpenList }) => {
  const { t } = useLanguage();
  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-surface dark:bg-slate-900 shadow-sm p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Tag className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
          <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">{t('quoteOnly.stats.title')}</h3>
        </div>
        <button
          type="button"
          onClick={onOpenList}
          className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
        >
          {t('quoteOnly.stats.viewAll')}
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1 border-t border-slate-100 dark:border-slate-800">
        <Metric label={t('quoteOnly.stats.open')} value={stats.openQuotes} />
        <Metric label={t('quoteOnly.stats.quotedMonth')} value={stats.quotedThisMonth} hint={month} />
        <Metric
          label={t('quoteOnly.stats.avgDays')}
          value={stats.avgTimeToQuoteDays !== null ? `${stats.avgTimeToQuoteDays}` : '—'}
          hint={t('quoteOnly.stats.daysUnit')}
        />
        <Metric
          label={t('quoteOnly.stats.converted')}
          value={stats.convertedRatePct !== null ? `${stats.convertedRatePct}%` : '—'}
          hint={`${stats.convertedCount}/${stats.quotedTotal}`}
        />
      </div>
    </section>
  );
};
