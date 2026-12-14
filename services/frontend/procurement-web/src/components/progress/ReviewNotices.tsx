import React, { useMemo } from 'react';
import { Combine, History } from 'lucide-react';
import { useProcurement } from '../../context/ProcurementContext';
import { useLanguage } from '../../context/LanguageContext';
import { lookupQCode } from '../../data/nexacroItems';
import type { RequisitionItem, ReviewField } from '../../types/requisition';
import { POOLABLE_STATUSES, moqPool } from '../../utils/purchasePrep';
import { fmt, lastAskOf, rejectionReasonOf, timelineOf } from './reviewTimeline';

/** Requests for the same code that only reach MOQ together: the requestor could not know, LEC decides. */
export const MoqPoolNote: React.FC<{ req: RequisitionItem }> = ({ req }) => {
  const { requisitions } = useProcurement();
  const { t } = useLanguage();
  const pool = useMemo(() => {
    if (!req.itemCode || !POOLABLE_STATUSES.includes(req.status)) return null;
    const item = lookupQCode(req.itemCode);
    const peers = requisitions
      .filter((r) => r.id !== req.id && r.itemCode === req.itemCode && POOLABLE_STATUSES.includes(r.status))
      .map((r) => ({ ref: r.code, quantity: r.approvedQuantity ?? r.quantity, team: r.department, processStep: r.processStep, status: r.status }));
    return moqPool(req.approvedQuantity ?? req.quantity, item?.min_order_qty || req.moq || 1, peers);
  }, [requisitions, req]);
  if (!pool) return null;
  return (
    <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1" aria-label={t('reviewPanel.moq.aria')}>
      <div className="font-bold flex items-center gap-1.5">
        <Combine className="w-3.5 h-3.5" /> {t('reviewPanel.moq.title', { moq: pool.moq, qty: pool.quantity, unit: req.unit, count: pool.peers.length })}
      </div>
      <ul className="text-[11px] space-y-0.5">
        {pool.peers.map((p) => (
          <li key={p.ref} className="font-mono">
            {p.ref} · {p.quantity} {req.unit} · {p.team ?? '—'} · {p.processStep ?? '—'} · {p.status}
          </li>
        ))}
      </ul>
      <div className="text-[11px]">
        {pool.roundedTotal !== pool.total
          ? t('reviewPanel.moq.totalRounded', { total: pool.total, unit: req.unit, rounded: pool.roundedTotal })
          : t('reviewPanel.moq.total', { total: pool.total, unit: req.unit })}
      </div>
    </div>
  );
};

/** What LEC asked while the request waits for the requestor, or why it was rejected. */
export const ReviewStatusNotice: React.FC<{ req: RequisitionItem }> = ({ req }) => {
  const { t } = useLanguage();
  const fieldLabel = (f: ReviewField) => t(`reviewPanel.field.${f}`);
  const lastAsk = req.status === 'FEEDBACK_PENDING' ? lastAskOf(req) : undefined;
  const rejectionReason = rejectionReasonOf(req);
  if (lastAsk) {
    return (
      <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-100">
        <div className="font-bold">{t('reviewPanel.askedOn', { who: lastAsk.by, at: fmt(lastAsk.at) })}</div>
        <div>{lastAsk.note}</div>
        <div className="mt-1 text-[11px]">
          {t('reviewPanel.toCorrect', { fields: lastAsk.fields?.length ? lastAsk.fields.map(fieldLabel).join(', ') : t('reviewPanel.anyField') })}
        </div>
      </div>
    );
  }
  if (!rejectionReason) return null;
  return (
    <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200">
      <div className="font-bold">
        {[
          t('reviewPanel.rejected'),
          req.reviewerName && t('reviewPanel.rejectedBy', { name: req.reviewerName }),
          req.reviewedAt && t('reviewPanel.rejectedOn', { at: fmt(req.reviewedAt) }),
        ]
          .filter(Boolean)
          .join(' ')}
      </div>
      <div>{rejectionReason}</div>
    </div>
  );
};

/** Review history and conversation, oldest first. */
export const ReviewHistory: React.FC<{ req: RequisitionItem }> = ({ req }) => {
  const { t } = useLanguage();
  const fieldLabel = (f: ReviewField) => t(`reviewPanel.field.${f}`);
  const entries = timelineOf(req, t);
  if (!entries.length && !req.changeLog?.length) return null;
  return (
    <details className="text-[11px]" open>
      <summary className="cursor-pointer font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1">
        <History className="w-3 h-3" /> {t('progress.historyTitle', 'Review history & conversation')} ({entries.length})
      </summary>
      <ol className="mt-1.5 space-y-1">
        {entries.map((e) => (
          <li key={e.id} className="flex gap-2">
            <span className="font-mono text-slate-500 shrink-0 dark:text-slate-400">{fmt(e.at)}</span>
            <span>
              <b>{e.title}</b>
              {e.stageText && <span className="text-slate-500 dark:text-slate-400"> ({e.stageText})</span>} · {e.by}
              {e.revision ? ` · ${t('reviewPanel.hist.rev', { n: e.revision })}` : ''}
              {e.quantity !== undefined && ` · ${e.quantity} ${req.unit}`}
              {e.reviewer && ` → ${e.reviewer}`}
              {e.fields && ` · ${t('reviewPanel.hist.fields', { fields: e.fields.length ? e.fields.map(fieldLabel).join(', ') : t('reviewPanel.hist.any') })}`}
              {e.onBehalfOf && <span className="text-slate-500 dark:text-slate-400"> {t('reviewPanel.hist.for', { name: e.onBehalfOf })}</span>}
              {e.note && <span className="text-slate-500 dark:text-slate-400"> — {e.note}</span>}
            </span>
          </li>
        ))}
      </ol>
    </details>
  );
};
