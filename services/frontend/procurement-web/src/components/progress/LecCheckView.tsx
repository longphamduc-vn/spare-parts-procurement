import React from 'react';
import { CheckCircle2, Circle, Clock, XCircle } from 'lucide-react';
import type { RequisitionItem } from '../../types/requisition';
import { daysSince, lecCheck, priceStep, type CheckState, type Holder, type PriceStep } from '../../utils/lecCheck';
import { reviewPosition, stageOf } from '../../utils/review';
import { upStatusLabel } from '../../utils/qcodeStatusLabels';
import { isUnusedStopReason } from '../../utils/qcodeVerdict';

const ICON: Record<CheckState, React.ReactNode> = {
  OK: <CheckCircle2 className="w-3 h-3 text-emerald-700 dark:text-emerald-400" />,
  NOT_NEEDED: <Circle className="w-3 h-3 text-slate-300" />,
  SKIPPED: <Circle className="w-3 h-3 text-rose-400" />,
  NEEDED: <XCircle className="w-3 h-3 text-rose-600" />,
  WAITING: <Clock className="w-3 h-3 text-amber-700 dark:text-amber-400" />,
  REFUSED: <XCircle className="w-3 h-3 text-slate-700 dark:text-slate-300" />,
};
export const HOLDER_LABEL: Record<Holder, string> = { REQUESTOR: 'Requestor', MASTER_CODE: 'Master Code', PURCHASER: 'Purchaser', LEC: 'LEC' };
const days = (since: string) => {
  const d = daysSince(since);
  return d === 0 ? 'today' : `${d}d`;
};

/** The three checks of one requisition, as words: information, Active Code, price. */
export function checkLines(req: RequisitionItem) {
  const c = lecCheck(req);
  const info = c.info === 'WAITING' ? `waiting for the requestor (${days(c.since)})` : 'complete';
  const ac = req.activeCode;
  const active =
    c.active === 'NOT_NEEDED'
      ? 'not needed'
      : c.active === 'OK'
        ? 'active'
        : c.active === 'WAITING'
          ? `requested from ${ac?.contact ?? '—'} (${days(ac?.requestedAt ?? c.since)})`
          : c.active === 'REFUSED'
            ? `refused${ac?.note ? `: ${ac.note}` : ''}`
            : 'to request';
  const q = req.quote;
  const price =
    c.price === 'SKIPPED'
      ? 'urgent: goes without a price'
      : c.price === 'WAITING'
        ? `requested from ${q?.purchaser ?? '—'} (${days(q?.requestedAt ?? c.since)})`
        : c.price === 'NEEDED'
          ? 'to request'
          : c.priceSource === 'QUOTE'
            ? `quoted ${q?.unitPrice} ${req.currency}`
            : 'reference price';
  return {
    check: c,
    rows: [
      { key: 'info', label: 'Information', state: c.info, text: info },
      { key: 'active', label: 'Active Code', state: c.active, text: active },
      { key: 'price', label: 'Price', state: c.price, text: price },
    ],
  };
}

/** Table cell: compact checks and the verdict. */
export const ReadinessCell: React.FC<{ req: RequisitionItem }> = ({ req }) => {
  const { check, rows } = checkLines(req);
  // Past the LEC check (requestor confirmation, cost team, final approval): where it is now.
  if (stageOf(req) !== 'LEC') return <div className="text-[11px] text-slate-500 dark:text-slate-400">{reviewPosition(req) ?? '—'}</div>;
  return (
    <div className="space-y-0.5 text-[10px]" data-ready={check.ready}>
      {rows.map((r) => (
        <div key={r.key} className="flex items-center gap-1 whitespace-nowrap" title={`${r.label}: ${r.text}`}>
          {ICON[r.state]}
          <span className="font-semibold text-slate-600 dark:text-slate-300">{r.label}</span>
          <span className="text-slate-500 truncate max-w-[140px] dark:text-slate-400">{r.text}</span>
        </div>
      ))}
      <div className={`mt-0.5 inline-block px-1.5 py-0.5 rounded font-bold ${check.ready ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>
        {check.ready ? 'Ready' : `Missing: ${check.missing.join(', ')}`}
      </div>
    </div>
  );
};

const STEP_ORDER: PriceStep[] = ['ASSIGN', 'EMS', 'MAIL', 'PRICE', 'DONE'];

/** The price steps of a requisition, as words: purchaser, EMS request, mail, price in EMS. */
export function priceLines(req: RequisitionItem): { key: PriceStep; label: string; state: CheckState; text: string }[] {
  const q = req.quote;
  const at = STEP_ORDER.indexOf(priceStep(q));
  const state = (i: number, waiting = false): CheckState => (at > i ? 'OK' : at === i ? (waiting ? 'WAITING' : 'NEEDED') : 'NOT_NEEDED');
  const when = (iso?: string) => (iso ? ` (${days(iso)})` : '');
  return [
    {
      key: 'ASSIGN',
      label: 'Purchaser',
      state: state(0, Boolean(q?.assignAskedAt)),
      text: q?.purchaser ?? (q?.assignAskedAt ? `asked ${q.assignAskedFrom ?? ''} to assign${when(q.assignAskedAt)}` : 'not assigned'),
    },
    { key: 'EMS', label: 'EMS request', state: state(1), text: q?.emsRequestedAt ? `requested${when(q.emsRequestedAt)}` : 'not requested' },
    { key: 'MAIL', label: 'Mail', state: state(2), text: q?.status === 'REQUESTED' || q?.status === 'RECEIVED' ? `sent${when(q.requestedAt)}` : 'not sent' },
    {
      key: 'PRICE',
      label: 'Price in EMS',
      state: state(3, true),
      text:
        q?.status === 'RECEIVED'
          ? `${q.unitPrice} ${req.currency}`
          : q?.emsStatus
            ? `${upStatusLabel(q.emsStatus)}${when(q.checkedAt)}`
            : 'not yet',
    },
  ];
}

/** Table cell for the Active Code view: Stop PO reason + request state. */
export const ActiveCodeCell: React.FC<{ req: RequisitionItem; stopReason?: string }> = ({ req, stopReason }) => {
  const { rows } = checkLines(req);
  const active = rows.find((r) => r.key === 'active')!;
  const unused = isUnusedStopReason(stopReason);
  const reasonLabel = stopReason?.trim() || 'Stop PO (no reason)';
  return (
    <div className="space-y-1 text-[10px]">
      <div
        className={`inline-flex items-center px-1.5 py-0.5 rounded border font-semibold ${
          unused
            ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
            : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
        }`}
        title={reasonLabel}
      >
        <span className="truncate max-w-[180px]">{reasonLabel}</span>
      </div>
      <div className="flex items-center gap-1 whitespace-nowrap" title={`${active.label}: ${active.text}`}>
        {ICON[active.state]}
        <span className="text-slate-600 dark:text-slate-300 truncate max-w-[160px]">{active.text}</span>
      </div>
    </div>
  );
};

/** Table cell for the price view: only the price steps. */
export const PriceStepsCell: React.FC<{ req: RequisitionItem }> = ({ req }) => (
  <div className="space-y-0.5 text-[10px]" data-price-step={priceStep(req.quote)}>
    {priceLines(req).map((r) => (
      <div key={r.key} className="flex items-center gap-1 whitespace-nowrap" title={`${r.label}: ${r.text}`}>
        {ICON[r.state]}
        <span className="font-semibold text-slate-600 dark:text-slate-300">{r.label}</span>
        <span className="text-slate-500 truncate max-w-[150px] dark:text-slate-400">{r.text}</span>
      </div>
    ))}
    {req.urgent && <div className="text-rose-600 font-semibold">Urgent: may go without a price</div>}
  </div>
);

/** Table cell: who holds the requisition and since when. */
export const HolderCell: React.FC<{ req: RequisitionItem }> = ({ req }) => {
  const c = lecCheck(req);
  const d = daysSince(c.since);
  return (
    <div className="text-[11px]">
      <div className="font-semibold">{HOLDER_LABEL[c.holder]}</div>
      <div className={`font-mono ${d >= 3 && c.holder !== 'LEC' ? 'text-rose-600 font-bold' : 'text-slate-500'} dark:text-slate-400`}>{days(c.since)}</div>
    </div>
  );
};

/** Detail view: the checklist before the monthly appraisal, with what is missing. */
export const ReadinessChecklist: React.FC<{ req: RequisitionItem; children?: React.ReactNode }> = ({ req, children }) => {
  const { check, rows } = checkLines(req);
  return (
    <section
      aria-label="Ready for the monthly appraisal"
      className={`p-3 rounded-xl border space-y-2 text-xs ${check.ready ? 'border-emerald-300 bg-emerald-50/50 dark:border-emerald-900 dark:bg-emerald-950/20' : 'border-amber-300 bg-amber-50/40 dark:border-amber-900 dark:bg-amber-950/20'}`}
    >
      <div className="flex items-center justify-between">
        <h4 className="font-bold">Ready for the monthly appraisal?</h4>
        <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${check.ready ? 'bg-emerald-700 text-white' : 'bg-amber-500 text-white'}`}>
          {check.ready ? 'Ready' : 'Not yet'}
        </span>
      </div>
      <ul className="space-y-1">
        {rows.map((r) => (
          <li key={r.key} className="flex items-center gap-1.5">
            {ICON[r.state]}
            <span className="font-semibold w-24">{r.label}</span>
            <span className="text-slate-600 dark:text-slate-300">{r.text}</span>
          </li>
        ))}
      </ul>
      <div className="text-[11px] text-slate-500 dark:text-slate-400">
        Now with <b>{HOLDER_LABEL[check.holder]}</b> since {days(check.since)}
        {req.urgent && <span className="ml-1 text-rose-600 font-semibold">· URGENT{req.urgentReason ? `: ${req.urgentReason}` : ''}</span>}
      </div>
      {children}
    </section>
  );
};
