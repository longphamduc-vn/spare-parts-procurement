import React from 'react';
import { AlertTriangle, CheckCircle2, Circle, Clock, XCircle } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import type { Translate } from '../../i18n/translate';
import type { RequisitionItem } from '../../types/requisition';
import type { OverdueAlert } from '../../utils/overdue';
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
const holderLabel = (h: Holder, t: Translate) => t(`progressDetail.check.holder.${h}`);
const days = (since: string, t: Translate) => {
  const d = daysSince(since);
  return d === 0 ? t('progressDetail.check.today') : t('progressDetail.check.days', { n: d });
};

/** The three checks of one requisition, as words: information, Active Code, price. */
export function checkLines(req: RequisitionItem, t: Translate) {
  const c = lecCheck(req);
  const info = c.info === 'WAITING' ? t('progressDetail.check.info.waiting', { age: days(c.since, t) }) : t('progressDetail.check.info.complete');
  const ac = req.activeCode;
  const active =
    c.active === 'NOT_NEEDED'
      ? t('progressDetail.check.active.notNeeded')
      : c.active === 'OK'
        ? t('progressDetail.check.active.ok')
        : c.active === 'WAITING'
          ? t('progressDetail.check.requestedFrom', { who: ac?.contact ?? '—', age: days(ac?.requestedAt ?? c.since, t) })
          : c.active === 'REFUSED'
            ? ac?.note
              ? t('progressDetail.check.active.refusedWhy', { note: ac.note })
              : t('progressDetail.check.active.refused')
            : t('progressDetail.check.toRequest');
  const q = req.quote;
  const price =
    c.price === 'SKIPPED'
      ? t('progressDetail.check.price.skipped')
      : c.price === 'WAITING'
        ? t('progressDetail.check.requestedFrom', { who: q?.purchaser ?? '—', age: days(q?.requestedAt ?? c.since, t) })
        : c.price === 'NEEDED'
          ? t('progressDetail.check.toRequest')
          : c.priceSource === 'QUOTE'
            ? t('progressDetail.check.price.quoted', { price: q?.unitPrice ?? '', currency: req.currency })
            : t('progressDetail.check.price.reference');
  return {
    check: c,
    rows: [
      { key: 'info', label: t('progressDetail.check.label.info'), state: c.info, text: info },
      { key: 'active', label: t('progressDetail.check.label.active'), state: c.active, text: active },
      { key: 'price', label: t('progressDetail.check.label.price'), state: c.price, text: price },
    ],
  };
}

/** Table cell: compact checks and the verdict. */
export const ReadinessCell: React.FC<{ req: RequisitionItem }> = ({ req }) => {
  const { t } = useLanguage();
  const { check, rows } = checkLines(req, t);
  // Past the LEC check (requestor confirmation, cost team, final approval): where it is now.
  if (stageOf(req) !== 'LEC') return <div className="text-[11px] text-slate-500 dark:text-slate-400">{reviewPosition(req, t) ?? '—'}</div>;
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
        {check.ready ? t('progressDetail.check.ready') : t('progressDetail.check.missingList', { list: check.missing.map((m) => t(`progressDetail.check.missing.${m}`)).join(', ') })}
      </div>
    </div>
  );
};

const STEP_ORDER: PriceStep[] = ['ASSIGN', 'EMS', 'MAIL', 'PRICE', 'DONE'];

/** The price steps of a requisition, as words: purchaser, EMS request, mail, price in EMS. */
export function priceLines(req: RequisitionItem, t: Translate): { key: PriceStep; label: string; state: CheckState; text: string }[] {
  const q = req.quote;
  const at = STEP_ORDER.indexOf(priceStep(q));
  const state = (i: number, waiting = false): CheckState => (at > i ? 'OK' : at === i ? (waiting ? 'WAITING' : 'NEEDED') : 'NOT_NEEDED');
  const when = (iso?: string) => (iso ? ` (${days(iso, t)})` : '');
  return [
    {
      key: 'ASSIGN',
      label: t('progressDetail.check.step.ASSIGN'),
      state: state(0, Boolean(q?.assignAskedAt)),
      text: q?.purchaser ?? (q?.assignAskedAt ? `${t('progressDetail.check.sentWaiting')}${when(q.assignAskedAt)}` : t('progressDetail.check.notSent')),
    },
    {
      key: 'EMS',
      label: t('progressDetail.check.step.EMS'),
      state: state(1),
      text: q?.emsRequestedAt ? `${t('progressDetail.check.requested')}${when(q.emsRequestedAt)}` : t('progressDetail.check.notRequested'),
    },
    {
      key: 'MAIL',
      label: t('progressDetail.check.step.MAIL'),
      state: state(2),
      text: q?.status === 'REQUESTED' || q?.status === 'RECEIVED' ? `${t('progressDetail.check.sent')}${when(q.requestedAt)}` : t('progressDetail.check.notSent'),
    },
    {
      key: 'PRICE',
      label: t('progressDetail.check.step.PRICE'),
      state: state(3, true),
      text:
        q?.status === 'RECEIVED'
          ? `${q.unitPrice} ${req.currency}`
          : q?.emsStatus
            ? `${upStatusLabel(q.emsStatus)}${when(q.checkedAt)}`
            : t('progressDetail.check.notYet'),
    },
  ];
}

/** Table cell for the Active Code view: compact 2 lines (reason text + sent/unsent status pill). */
export const ActiveCodeCell: React.FC<{ req: RequisitionItem; stopReason?: string }> = ({ req, stopReason }) => {
  const { t } = useLanguage();
  const { rows } = checkLines(req, t);
  const active = rows.find((r) => r.key === 'active')!;
  const unused = isUnusedStopReason(stopReason);
  const reasonLabel = stopReason?.trim() || t('reviewList.stopPoNoReason');
  const age = days(req.activeCode?.requestedAt ?? lecCheck(req).since, t);
  const stateCls =
    active.state === 'WAITING'
      ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800'
      : active.state === 'OK'
        ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
        : active.state === 'REFUSED'
          ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
          : 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-800';
  const stateLabel =
    active.state === 'WAITING'
      ? t('reviewList.activeCodeState.WAITING_AGE', { age })
      : active.state === 'OK'
        ? t('reviewList.activeCodeState.OK')
        : active.state === 'REFUSED'
          ? t('reviewList.activeCodeState.REFUSED')
          : t('reviewList.activeCodeState.NEEDED');
  return (
    <div className="space-y-1 text-[10px]">
      <div
        className={`font-semibold truncate max-w-[180px] ${
          unused ? 'text-amber-700 dark:text-amber-400' : 'text-rose-700 dark:text-rose-400'
        }`}
        title={reasonLabel}
      >
        {reasonLabel}
      </div>
      <span
        title={`${active.label}: ${active.text}`}
        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border font-semibold ${stateCls}`}
      >
        {ICON[active.state]}
        {stateLabel}
      </span>
    </div>
  );
};

/** Table cell for the price view: only the price steps. */
export const PriceStepsCell: React.FC<{ req: RequisitionItem }> = ({ req }) => {
  const { t } = useLanguage();
  return (
    <div className="space-y-0.5 text-[10px]" data-price-step={priceStep(req.quote)}>
      {priceLines(req, t).map((r) => (
        <div key={r.key} className="flex items-center gap-1 whitespace-nowrap" title={`${r.label}: ${r.text}`}>
          {ICON[r.state]}
          <span className="font-semibold text-slate-600 dark:text-slate-300">{r.label}</span>
          <span className="text-slate-500 truncate max-w-[150px] dark:text-slate-400">{r.text}</span>
        </div>
      ))}
      {req.urgent && <div className="text-rose-600 font-semibold">{t('progressDetail.check.urgentNoPrice')}</div>}
    </div>
  );
};

/** Table cell: who holds the requisition, since when, and overdue warning. */
export const HolderCell: React.FC<{ req: RequisitionItem; overdue?: OverdueAlert }> = ({ req, overdue }) => {
  const { t } = useLanguage();
  const c = lecCheck(req);
  const d = daysSince(c.since);
  const late = Boolean(overdue);
  const age = overdue
    ? overdue.hours >= 24
      ? t('progressDetail.check.days', { n: Math.floor(overdue.hours / 24) })
      : t('progressDetail.check.hours', { n: overdue.hours })
    : days(c.since, t);
  return (
    <div className="text-[11px]" title={overdue ? `${overdue.title} (${t('progressDetail.check.hours', { n: overdue.hours })})` : undefined}>
      <div className="font-semibold">{holderLabel(c.holder, t)}</div>
      <div
        className={`inline-flex items-center gap-1 font-mono tabular-nums ${
          late || (d >= 3 && c.holder !== 'LEC')
            ? 'text-rose-600 dark:text-rose-400 font-bold'
            : 'text-slate-500 dark:text-slate-400'
        }`}
      >
        {late && <AlertTriangle className="w-3 h-3 shrink-0" />}
        <span>{age}</span>
      </div>
    </div>
  );
};

/** Detail view: the checklist before the monthly appraisal, with what is missing. */
export const ReadinessChecklist: React.FC<{ req: RequisitionItem; children?: React.ReactNode }> = ({ req, children }) => {
  const { t } = useLanguage();
  const { check, rows } = checkLines(req, t);
  return (
    <section
      aria-label={t('progressDetail.check.readyTitle')}
      className={`p-3 rounded-xl border space-y-2 text-xs ${check.ready ? 'border-emerald-300 bg-emerald-50/50 dark:border-emerald-900 dark:bg-emerald-950/20' : 'border-amber-300 bg-amber-50/40 dark:border-amber-900 dark:bg-amber-950/20'}`}
    >
      <div className="flex items-center justify-between">
        <h4 className="font-bold">{t('progressDetail.check.readyQuestion')}</h4>
        <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${check.ready ? 'bg-emerald-700 text-white' : 'bg-amber-500 text-white'}`}>
          {check.ready ? t('progressDetail.check.ready') : t('progressDetail.check.notReady')}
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
        {t('progressDetail.check.nowWith', { who: holderLabel(check.holder, t), since: days(check.since, t) })}
        {req.urgent && <span className="ml-1 text-rose-600 font-semibold">· {req.urgentReason ? t('progressDetail.check.urgentWhy', { reason: req.urgentReason }) : t('progressDetail.check.urgent')}</span>}
      </div>
      {children}
    </section>
  );
};
