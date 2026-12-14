import React from 'react';
import { Check, Mail, RefreshCw, UserCheck, Zap } from 'lucide-react';
import { SelectionBar, selectionButton } from '../qcode/table/QCodeTable';
import { useLanguage } from '../../context/LanguageContext';
import type { SourcingContacts } from '../../utils/sourcing';
import type { RequisitionItem } from '../../types';
import type { RequestMode } from '../progress/CodeIssuePanel';

const barInput =
  'px-2 py-1.5 rounded-lg text-slate-900 bg-white border border-slate-300 dark:text-slate-100 dark:bg-slate-800 dark:border-slate-700';
const approveButton = 'px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold inline-flex items-center gap-1.5 disabled:opacity-40';

/** What the selected requisitions can do: each list holds the ones at the step the action needs. */
export interface ReviewBatch {
  needAssign: RequisitionItem[];
  needEms: RequisitionItem[];
  needMail: RequisitionItem[];
  forPrice: RequisitionItem[];
  forActive: RequisitionItem[];
  forEms: RequisitionItem[];
  forReassign: RequisitionItem[];
  forPoRequest: RequisitionItem[];
  forMarkOver: RequisitionItem[];
  forReclassify: RequisitionItem[];
  approvePlan: { toLeader: number; final: number; notAllowed: number };
}

/**
 * The LEC's selection bar on the Review list (Part lookup's SelectionBar): the buttons depend on
 * the chip (price steps, Active Code or the review steps) and show only what applies.
 */
export const ReviewBatchBar: React.FC<{
  count: number;
  batch: ReviewBatch;
  groupIssue: 'ACTIVE_CODE' | 'QUOTE' | null;
  isCheck: boolean;
  confirmApprove: boolean;
  onConfirmApprove: (open: boolean) => void;
  onApprove: () => void;
  onRequest: (mode: RequestMode) => void;
  assignWho: string;
  onAssignWho: (who: string) => void;
  contacts: SourcingContacts;
  onAssign: () => void;
  onEmsRequest: () => void;
  onCheckEms: () => void;
  checkingEms: boolean;
  onReassign: () => void;
  onPoRequest: () => void;
  onNotify: () => void;
  overReason: string;
  onOverReason: (v: string) => void;
  overReasons: string[];
  onMarkOver: () => void;
  reasonGroup: string;
  onReasonGroup: (v: string) => void;
  reasonGroups: string[];
  onReclassify: () => void;
  onClear: () => void;
}> = (p) => {
  const { t } = useLanguage();
  const b = p.batch;
  const plan = b.approvePlan;
  const checkEms = (n: number) =>
    n > 0 && (
      <button type="button" onClick={p.onCheckEms} disabled={p.checkingEms} className={`${selectionButton.secondary} disabled:opacity-40`}>
        <RefreshCw className="w-3.5 h-3.5" /> {t('reviewList.bar.checkEms', { count: n })}
      </button>
    );

  return (
    <SelectionBar count={p.count} onClear={p.onClear}>
      {p.confirmApprove ? (
        <>
          <span>
            {t('reviewList.bar.plan', { toLeader: plan.toLeader, final: plan.final })}
            {plan.notAllowed ? ` · ${t('reviewList.bar.notAllowed', { count: plan.notAllowed })}` : ''}
          </span>
          <button type="button" onClick={p.onApprove} disabled={plan.toLeader + plan.final === 0} className={approveButton}>
            {t('reviewList.bar.confirm')}
          </button>
          <button type="button" onClick={() => p.onConfirmApprove(false)} className={selectionButton.secondary}>
            {t('reviewList.bar.cancel')}
          </button>
        </>
      ) : p.groupIssue === 'QUOTE' ? (
        <>
          {b.needEms.length > 0 && (
            <button type="button" onClick={p.onEmsRequest} className={selectionButton.primary}>
              <Zap className="w-3.5 h-3.5" /> {t('reviewList.bar.requestEms', { count: b.needEms.length })}
            </button>
          )}
          {b.needAssign.length > 0 && (
            <span className="inline-flex items-center gap-1">
              <select aria-label={t('reviewList.bar.purchaser')} value={p.assignWho} onChange={(e) => p.onAssignWho(e.target.value)} className={`${barInput} w-40`}>
                <option value="GROUP">{t('reviewList.bar.byGroup')}</option>
                {p.contacts.PURCHASER.filter((c) => c.active).map((c) => (
                  <option key={c.employeeId} value={c.employeeId}>
                    {c.name}
                  </option>
                ))}
              </select>
              <button type="button" onClick={p.onAssign} className={selectionButton.secondary}>
                {t('reviewList.bar.assign', { count: b.needAssign.length })}
              </button>
              <button type="button" onClick={() => p.onRequest('ASSIGN')} className={selectionButton.secondary}>
                <Mail className="w-3.5 h-3.5" /> {t('reviewList.bar.askAssign', { count: b.needAssign.length })}
              </button>
            </span>
          )}
          {b.needMail.length > 0 && (
            <button type="button" onClick={() => p.onRequest('QUOTE')} className={selectionButton.secondary}>
              <Mail className="w-3.5 h-3.5" /> {t('reviewList.bar.mailPurchaser', { count: b.needMail.length })}
            </button>
          )}
          {checkEms(b.forPrice.length)}
        </>
      ) : p.groupIssue === 'ACTIVE_CODE' ? (
        <>
          {b.forActive.length > 0 && (
            <button type="button" onClick={() => p.onRequest('ACTIVE_CODE')} className={selectionButton.secondary}>
              <Mail className="w-3.5 h-3.5" /> {t('reviewList.bar.mailMasterCode', { count: b.forActive.length })}
            </button>
          )}
          {checkEms(b.forEms.length)}
        </>
      ) : (
        <>
          {plan.toLeader + plan.final > 0 && (
            <button type="button" onClick={() => p.onConfirmApprove(true)} className={approveButton}>
              <Check className="w-3.5 h-3.5" />{' '}
              {t(plan.final === 0 ? 'reviewList.bar.approveToAppraisal' : plan.toLeader === 0 ? 'reviewList.bar.approveFinal' : 'reviewList.bar.approve', {
                count: plan.toLeader + plan.final,
              })}
            </button>
          )}
          {b.forPoRequest.length > 0 && (
            <button type="button" onClick={p.onPoRequest} className={selectionButton.primary}>
              <Zap className="w-3.5 h-3.5" /> {t('reviewList.bar.poRequest', { count: b.forPoRequest.length })}
            </button>
          )}
          {b.forReassign.length > 0 && (
            <button type="button" onClick={p.onReassign} className={selectionButton.secondary}>
              <UserCheck className="w-3.5 h-3.5" /> {t('reviewList.bar.reassign', { count: b.forReassign.length })}
            </button>
          )}
          {checkEms(b.forEms.length)}
          <button type="button" onClick={p.onNotify} className={selectionButton.secondary}>
            <Mail className="w-3.5 h-3.5" /> {t('reviewList.bar.notify')}
          </button>
          {!p.isCheck && b.forMarkOver.length > 0 && (
            <span className="inline-flex items-center gap-1">
              <input
                aria-label={t('reviewList.bar.overReasonAria')}
                list="batch-over-reasons"
                value={p.overReason}
                onChange={(e) => p.onOverReason(e.target.value)}
                placeholder={t('reviewList.bar.overReasonPlaceholder')}
                className={`${barInput} w-36`}
              />
              <datalist id="batch-over-reasons">
                {p.overReasons.map((o) => (
                  <option key={o} value={o} />
                ))}
              </datalist>
              <button type="button" onClick={p.onMarkOver} disabled={!p.overReason.trim()} className={`${selectionButton.secondary} disabled:opacity-40`}>
                {t('reviewList.bar.markOver', { count: b.forMarkOver.length })}
              </button>
            </span>
          )}
          {!p.isCheck && b.forReclassify.length > 0 && (
            <span className="inline-flex items-center gap-1">
              <input
                aria-label={t('reviewList.bar.groupAria')}
                list="batch-reason-groups"
                value={p.reasonGroup}
                onChange={(e) => p.onReasonGroup(e.target.value)}
                placeholder={t('reviewList.bar.groupPlaceholder')}
                className={`${barInput} w-44`}
              />
              <datalist id="batch-reason-groups">
                {p.reasonGroups.map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
              <button type="button" onClick={p.onReclassify} disabled={!p.reasonGroup.trim()} className={`${selectionButton.secondary} disabled:opacity-40`}>
                {t('reviewList.bar.setGroup', { count: b.forReclassify.length })}
              </button>
            </span>
          )}
        </>
      )}
    </SelectionBar>
  );
};
