import React, { useMemo } from 'react';
import { AlertTriangle, ArrowRight, Wallet } from 'lucide-react';
import { useProcurement } from '../../context/ProcurementContext';
import { useLanguage } from '../../context/LanguageContext';
import { lookupQCode } from '../../data/nexacroItems';
import type { RequisitionItem } from '../../types/requisition';
import { costOverview } from '../../utils/cost';
import { isOpenForReview } from '../../utils/review';

// costOverview names its quantity steps in English; their text keys (progress.cost.step.*):
const STEP_KEY: Record<string, string> = {
  Requested: 'requested',
  'Leader approved': 'leaderApproved',
  'Final approved': 'finalApproved',
  Current: 'current',
  'Rounded to MOQ': 'moq',
};

const Tile: React.FC<{ label: string; value: string; sub?: React.ReactNode; tone?: string }> = ({ label, value, sub, tone = 'text-slate-900 dark:text-slate-100' }) => (
  <div className="p-2 rounded-lg bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-800 min-w-0">
    <div className="text-[10px] uppercase font-bold text-slate-500 truncate dark:text-slate-400">{label}</div>
    <div className={`font-mono font-bold text-sm ${tone}`}>{value}</div>
    {sub && <div className="text-[10px] text-slate-500 truncate dark:text-slate-400">{sub}</div>}
  </div>
);

/** Money of one requisition at a glance: price and its source, quantities, MOQ, savings, limit and related spend. */
export const CostOverviewCard: React.FC<{ req: RequisitionItem }> = ({ req }) => {
  const { t } = useLanguage();
  const { lecReviewers, requisitions } = useProcurement();
  const item = req.itemCode ? lookupQCode(req.itemCode) : null;
  const c = useMemo(() => costOverview(req, { item, reviewers: lecReviewers, requisitions }), [req, item, lecReviewers, requisitions]);
  const money = (v: number) => `$${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const qty = (q: number) => `${q.toLocaleString()} ${c.unit}`;

  return (
    <section className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2 text-[11px]" aria-label={t('progressDetail.cost.title')}>
      <div className="font-bold flex items-center gap-1.5 text-slate-800 dark:text-slate-100">
        <Wallet className="w-3.5 h-3.5 text-indigo-600" /> {t('progressDetail.cost.title')}
        <span className="font-normal text-slate-500 dark:text-slate-400">({c.currency})</span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
        <Tile
          label={t('progressDetail.cost.unitPrice')}
          value={c.noPrice ? t('progressDetail.cost.noPrice') : money(c.unitPrice)}
          tone={c.noPrice ? 'text-rose-600' : undefined}
          sub={c.priceSource === 'COST_TEAM' ? (c.priceBy ? t('progressDetail.cost.costTeamBy', { name: c.priceBy }) : t('progressDetail.cost.costTeam')) : t('progressDetail.cost.asRegistered')}
        />
        <Tile label={t('progressDetail.cost.requested')} value={money(c.requested.amount)} sub={qty(c.requested.quantity)} />
        <Tile
          label={t('progressDetail.cost.approvedNow')}
          value={money(c.current.amount)}
          sub={
            c.reduction > 0 ? (
              <span className="text-emerald-700 font-semibold dark:text-emerald-400">−{money(c.reduction)} · {qty(c.current.quantity)}</span>
            ) : (
              qty(c.current.quantity)
            )
          }
        />
        <Tile
          label={t('progressDetail.cost.toPurchase')}
          value={money(c.netPurchase)}
          tone="text-indigo-700 dark:text-indigo-300"
          sub={
            c.savings > 0 && c.strategy ? (
              <span className="text-emerald-700 dark:text-emerald-400">{t('progressDetail.cost.after', { amount: money(c.savings), strategy: t(`progressDetail.cost.strategy.${c.strategy}`) })}</span>
            ) : (
              t('progressDetail.cost.noSaving')
            )
          }
        />
      </div>

      <ul className="space-y-0.5 text-slate-600 dark:text-slate-300">
        {c.noPrice && (
          <li className="flex items-center gap-1 text-rose-600 font-semibold">
            <AlertTriangle className="w-3 h-3" /> {t('progressDetail.cost.noUsablePrice')}
          </li>
        )}
        {(c.registeredUnitPrice !== undefined || c.catalogPrice !== undefined) && (
          <li>
            {t('progressDetail.cost.price')}
            {c.registeredUnitPrice !== undefined && (
              <>
                {' '}
                {t('progressDetail.cost.registeredNow', { registered: money(c.registeredUnitPrice), now: money(c.unitPrice) })}
                <span className={c.unitPrice > c.registeredUnitPrice ? 'text-rose-600' : 'text-emerald-700 dark:text-emerald-400'}>
                  {' '}
                  {t('progressDetail.cost.onQuantity', {
                    sign: c.unitPrice > c.registeredUnitPrice ? '+' : '−',
                    amount: money(Math.abs(c.unitPrice - c.registeredUnitPrice) * c.current.quantity),
                  })}
                </span>
              </>
            )}
            {c.catalogPrice !== undefined && <> · {t('progressDetail.cost.catalogNow', { price: money(c.catalogPrice) })}</>}
          </li>
        )}
        {c.steps.length > 0 && (
          <li className="flex flex-wrap items-center gap-1">
            {t('progressDetail.cost.quantity')}
            {[c.requested, ...c.steps].map((s, i) => (
              <span key={s.label} className="inline-flex items-center gap-1">
                {i > 0 && <ArrowRight className="w-3 h-3 text-slate-400" />}
                {t(`progressDetail.cost.step.${STEP_KEY[s.label] ?? 'current'}`)} <b className="font-mono">{qty(s.quantity)}</b> ({money(s.amount)})
              </span>
            ))}
          </li>
        )}
        {c.moqRounded && (
          <li className="text-amber-700 dark:text-amber-300">
            {t('progressDetail.cost.moq', { moq: c.moq, qty: qty(c.moqRounded.quantity), amount: money(c.moqRounded.amount), extra: money(c.moqRounded.amount - c.current.amount) })}
          </li>
        )}
        {c.limit && isOpenForReview(req.status) && (
          <li className={c.limit.exceeded ? 'text-rose-600 font-semibold' : ''}>
            {t(c.limit.exceeded ? 'progressDetail.cost.limitAbove' : 'progressDetail.cost.limitWithin', { reviewer: c.limit.reviewer, amount: money(c.limit.amount) })}
          </li>
        )}
        {c.sameCode.count > 0 && (
          <li>
            {t('progressDetail.cost.sameCode', {
              n: c.sameCode.count,
              qty: qty(c.sameCode.quantity),
              amount: money(c.sameCode.amount),
              total: money(c.sameCode.amount + c.current.amount),
            })}
          </li>
        )}
        <li className="text-slate-500 dark:text-slate-400">
          {t('progressDetail.cost.team', { team: req.department, n: c.team.count, amount: money(c.team.amount) })}
        </li>
      </ul>
    </section>
  );
};
