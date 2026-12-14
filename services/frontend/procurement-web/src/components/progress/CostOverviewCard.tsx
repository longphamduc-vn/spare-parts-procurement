import React, { useMemo } from 'react';
import { AlertTriangle, ArrowRight, Wallet } from 'lucide-react';
import { useProcurement } from '../../context/ProcurementContext';
import { lookupQCode } from '../../data/nexacroItems';
import type { RequisitionItem } from '../../types/requisition';
import { costOverview } from '../../utils/cost';
import { isOpenForReview } from '../../utils/review';

const STRATEGY_LABEL: Record<NonNullable<RequisitionItem['procurementStrategy']>, string> = {
  PURCHASE_NEW: 'new purchase',
  WH_TRANSFER: 'WH2 transfer',
  WORKSHOP_REPAIR: 'workshop repair',
  CI_SUBSTITUTE: 'substitute code',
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
  const { lecReviewers, requisitions } = useProcurement();
  const item = req.itemCode ? lookupQCode(req.itemCode) : null;
  const c = useMemo(() => costOverview(req, { item, reviewers: lecReviewers, requisitions }), [req, item, lecReviewers, requisitions]);
  const money = (v: number) => `$${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const qty = (q: number) => `${q.toLocaleString()} ${c.unit}`;

  return (
    <section className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2 text-[11px]" aria-label="Cost overview">
      <div className="font-bold flex items-center gap-1.5 text-slate-800 dark:text-slate-100">
        <Wallet className="w-3.5 h-3.5 text-indigo-600" /> Cost overview
        <span className="font-normal text-slate-500 dark:text-slate-400">({c.currency})</span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
        <Tile
          label="Unit price"
          value={c.noPrice ? 'No price' : money(c.unitPrice)}
          tone={c.noPrice ? 'text-rose-600' : undefined}
          sub={c.priceSource === 'COST_TEAM' ? `Cost team${c.priceBy ? ` (${c.priceBy})` : ''}` : 'As registered'}
        />
        <Tile label="Requested" value={money(c.requested.amount)} sub={qty(c.requested.quantity)} />
        <Tile
          label="Approved now"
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
          label="To purchase"
          value={money(c.netPurchase)}
          tone="text-indigo-700 dark:text-indigo-300"
          sub={c.savings > 0 && c.strategy ? <span className="text-emerald-700 dark:text-emerald-400">after {money(c.savings)} by {STRATEGY_LABEL[c.strategy]}</span> : 'no saving chosen'}
        />
      </div>

      <ul className="space-y-0.5 text-slate-600 dark:text-slate-300">
        {c.noPrice && (
          <li className="flex items-center gap-1 text-rose-600 font-semibold">
            <AlertTriangle className="w-3 h-3" /> No usable price in EMS (Complete RFQ without a price, or $0): an RFQ is needed before the amount is final
          </li>
        )}
        {(c.registeredUnitPrice !== undefined || c.catalogPrice !== undefined) && (
          <li>
            Price:
            {c.registeredUnitPrice !== undefined && (
              <>
                {' '}registered at <b className="font-mono">{money(c.registeredUnitPrice)}</b>, now <b className="font-mono">{money(c.unitPrice)}</b>
                <span className={c.unitPrice > c.registeredUnitPrice ? 'text-rose-600' : 'text-emerald-700 dark:text-emerald-400'}>
                  {' '}({c.unitPrice > c.registeredUnitPrice ? '+' : '−'}
                  {money(Math.abs(c.unitPrice - c.registeredUnitPrice) * c.current.quantity)} on this quantity)
                </span>
              </>
            )}
            {c.catalogPrice !== undefined && <> · EMS catalog price now <b className="font-mono">{money(c.catalogPrice)}</b></>}
          </li>
        )}
        {c.steps.length > 0 && (
          <li className="flex flex-wrap items-center gap-1">
            Quantity:
            {[c.requested, ...c.steps].map((s, i) => (
              <span key={s.label} className="inline-flex items-center gap-1">
                {i > 0 && <ArrowRight className="w-3 h-3 text-slate-400" />}
                {s.label} <b className="font-mono">{qty(s.quantity)}</b> ({money(s.amount)})
              </span>
            ))}
          </li>
        )}
        {c.moqRounded && (
          <li className="text-amber-700 dark:text-amber-300">
            Not a multiple of MOQ {c.moq}: ordering {qty(c.moqRounded.quantity)} costs {money(c.moqRounded.amount)} (+{money(c.moqRounded.amount - c.current.amount)})
          </li>
        )}
        {c.limit && isOpenForReview(req.status) && (
          <li className={c.limit.exceeded ? 'text-rose-600 font-semibold' : ''}>
            Approval limit of {c.limit.reviewer}: {money(c.limit.amount)}
            {c.limit.exceeded ? ' – this amount is above it, an admin must give the final approval' : ' – within the limit'}
          </li>
        )}
        {c.sameCode.count > 0 && (
          <li>
            Same code: {c.sameCode.count} other open request{c.sameCode.count > 1 ? 's' : ''}, {qty(c.sameCode.quantity)}, {money(c.sameCode.amount)} · together{' '}
            <b className="font-mono">{money(c.sameCode.amount + c.current.amount)}</b>
          </li>
        )}
        <li className="text-slate-500 dark:text-slate-400">
          {req.department}: {c.team.count} other open request{c.team.count === 1 ? '' : 's'}, {money(c.team.amount)}
        </li>
      </ul>
    </section>
  );
};
