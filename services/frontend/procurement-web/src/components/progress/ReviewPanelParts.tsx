import React, { useMemo, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { useProcurement } from '../../context/ProcurementContext';
import { useLanguage } from '../../context/LanguageContext';
import { buttonClass, inputClass, labelClass } from '../common/Drawer';
import type { RequisitionItem } from '../../types/requisition';
import { STAGES, stageOf } from '../../utils/review';
import { overReasonOptions } from '../../utils/leaderReview';
import { normalizeGroup, requestorText } from '../../utils/reasonGroups';

/** The five review steps with the current one highlighted. */
export const Stepper: React.FC<{ req: RequisitionItem }> = ({ req }) => {
  const stage = stageOf(req);
  const closed = req.status === 'REJECTED' || req.status === 'WITHDRAWN';
  const current = STAGES.findIndex((s) => s.id === stage);
  const { t } = useLanguage();
  return (
    <ol className="grid grid-cols-5 gap-1" aria-label={t('reviewPanel.steps')}>
      {STAGES.map((s, i) => {
        const done = stage === 'DONE' || i < current;
        const now = !closed && i === current;
        return (
          <li
            key={s.id}
            aria-current={now ? 'step' : undefined}
            className={`p-1.5 rounded-lg border text-[10px] leading-tight ${
              now
                ? 'border-blue-600 bg-surface dark:bg-slate-900 text-blue-700 dark:text-blue-300 font-bold'
                : done
                  ? 'border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300'
                  : closed && i === current
                    ? 'border-rose-300 text-rose-600'
                    : 'border-slate-200 dark:border-slate-800 text-slate-500'
            }`}
          >
            <div className="flex items-center gap-1">
              {done ? <CheckCircle2 className="w-3 h-3 shrink-0" /> : <span className="font-mono">{i + 1}</span>}
              {t(`reviewPanel.stage.${s.id}`)}
            </div>
            <div className="font-normal opacity-80">{t(`reviewPanel.who.${s.id}`)}</div>
          </li>
        );
      })}
    </ol>
  );
};

/** LEC marks the requisition as over purchase with a common reason, or clears the mark. */
export const OverPurchaseMark: React.FC<{ req: RequisitionItem; onMark: (over: boolean, reason?: string) => void }> = ({ req, onMark }) => {
  const { requisitions } = useProcurement();
  const [reason, setReason] = useState(req.overPurchaseReason ?? '');
  const options = useMemo(() => overReasonOptions(requisitions), [requisitions]);
  const { t } = useLanguage();
  return (
    <div className="flex flex-wrap items-end gap-1.5 p-2 rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/50 dark:bg-amber-950/20">
      <div className="text-xs">
        <span className={labelClass}>{t('reviewPanel.over.title')}</span>
        <span className={req.overPurchase ? 'font-semibold text-amber-700 dark:text-amber-300' : 'text-slate-500 dark:text-slate-400'}>
          {req.overPurchase ? t('reviewPanel.over.marked', { reason: req.overPurchaseReason }) : t('reviewPanel.over.notMarked')}
        </span>
      </div>
      <input
        aria-label={t('reviewPanel.over.aria')}
        list="rv-over-reasons"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder={t('reviewPanel.over.placeholder')}
        className={`${inputClass} w-44`}
      />
      <datalist id="rv-over-reasons">
        {options.map((o) => <option key={o} value={o} />)}
      </datalist>
      <button type="button" onClick={() => onMark(true, reason)} className={buttonClass.secondary} disabled={!reason.trim()}>
        {req.overPurchase ? t('reviewPanel.over.update') : t('reviewPanel.over.mark')}
      </button>
      {req.overPurchase && (
        <button type="button" onClick={() => onMark(false)} className={buttonClass.danger}>
          {t('reviewPanel.over.clear')}
        </button>
      )}
    </div>
  );
};

/** LEC puts the requisition in a reason group, from what the requestor wrote (logged in the history). */
export const ReclassifyReason: React.FC<{
  req: RequisitionItem;
  /** Groups in use, offered for reuse; LEC may name a new one. */
  groups: string[];
  demandLabel?: string;
  onReclassify: (to: string, note?: string) => void;
}> = ({ req, groups, demandLabel, onReclassify }) => {
  const [to, setTo] = useState(req.reasonGroup ?? '');
  const [note, setNote] = useState('');
  const wrote = requestorText(req);
  const { t } = useLanguage();
  return (
    <div className="space-y-1.5 p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs">
      <div className="text-slate-600 dark:text-slate-300">
        <span className="font-semibold">{t('reviewPanel.group.requestor')}</span>
        {req.demandType ? `${req.demandType}${demandLabel ? ` · ${demandLabel}` : ''}` : '—'}
        {wrote && <div className="text-slate-500 dark:text-slate-400">{wrote}</div>}
      </div>
      <div className="flex flex-wrap items-end gap-1.5">
        <div>
          <span className={labelClass}>{t('reviewPanel.group.title')}</span>
          <input aria-label={t('reviewPanel.group.aria')} list={`groups-${req.id}`} value={to} onChange={(e) => setTo(e.target.value)} placeholder={t('reviewPanel.group.placeholder')} className={`${inputClass} w-48`} />
          <datalist id={`groups-${req.id}`}>
            {groups.map((g) => (
              <option key={g} value={g} />
            ))}
          </datalist>
        </div>
        <input aria-label={t('reviewPanel.group.noteAria')} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('reviewPanel.group.notePlaceholder')} className={`${inputClass} w-44`} />
        <button
          type="button"
          onClick={() => onReclassify(normalizeGroup(to, groups), note.trim() || undefined)}
          className={buttonClass.secondary}
          disabled={!to.trim() || normalizeGroup(to, groups) === req.reasonGroup}
        >
          {t('reviewPanel.group.set')}
        </button>
      </div>
    </div>
  );
};
