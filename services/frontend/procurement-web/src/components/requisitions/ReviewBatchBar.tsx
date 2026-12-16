import React from 'react';
import { Check, Mail, RefreshCw, Undo2, UserCheck, Zap } from 'lucide-react';
import { SelectionBar, selectionButton } from '../common/SelectionBar';
import { useLanguage } from '../../context/LanguageContext';
import type { RequisitionItem } from '../../types';
import type { RequestMode } from '../progress/CodeIssuePanel';

const barInput =
  'px-2 py-1.5 rounded-lg text-slate-900 bg-white border border-slate-300 dark:text-slate-100 dark:bg-slate-800 dark:border-slate-700';
const approveButton = 'px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold inline-flex items-center gap-1.5 disabled:opacity-40';

/** What the selected requisitions can do: each list holds the ones at the step the action needs. */
export interface ReviewBatch {
  needAskAssign: RequisitionItem[];
  assignWaiting: RequisitionItem[];
  needEms: RequisitionItem[];
  needMail: RequisitionItem[];
  forPrice: RequisitionItem[];
  forActive: RequisitionItem[];
  forActiveWaiting: RequisitionItem[];
  forEms: RequisitionItem[];
  forReassign: RequisitionItem[];
  forWithdraw: RequisitionItem[];
  forPoRequest: RequisitionItem[];
  forMarkOver: RequisitionItem[];
  forReclassify: RequisitionItem[];
  approvePlan: { toLeader: number; final: number; notAllowed: number };
}

/**
 * The LEC's selection bar on the Review list (the shared SelectionBar): the buttons depend on
 * the chip (price steps, Active Code or the review steps) and show only what applies.
 */
export const ReviewBatchBar: React.FC<{
  count: number;
  batch: ReviewBatch;
  groupIssue: 'ACTIVE_CODE' | 'QUOTE' | null;
  isCheck: boolean;
  isPrep?: boolean;
  isAppraisal?: boolean;
  isPoRequest?: boolean;
  poCheckFilter?: string;
  poReadyCount?: number;
  onExportSelectedCost?: () => void;
  confirmApprove: boolean;
  onConfirmApprove: (open: boolean) => void;
  onApprove: () => void;
  onRequest: (mode: RequestMode) => void;
  onEmsRequest: () => void;
  onCheckEms: () => void;
  checkingEms: boolean;
  onReassign: () => void;
  onPoRequest: () => void;
  onNotify: () => void;
  onBackToRegistration: () => void;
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
      ) : p.isPoRequest && p.groupIssue === 'QUOTE' ? (
        <>
          {b.needEms.length > 0 && (
            <button type="button" onClick={p.onEmsRequest} className={`${selectionButton.primary} whitespace-nowrap`}>
              <Zap className="w-3.5 h-3.5" /> {t('reviewList.bar.requestEms', { count: b.needEms.length })}
            </button>
          )}
          {b.needAskAssign.length > 0 && (
            <button type="button" onClick={() => p.onRequest('ASSIGN')} className={`${selectionButton.primary} whitespace-nowrap`}>
              <Mail className="w-3.5 h-3.5" /> {t('reviewList.bar.askAssign', { count: b.needAskAssign.length })}
            </button>
          )}
          {b.needMail.length > 0 && (
            <button type="button" onClick={() => p.onRequest('QUOTE')} className={`${selectionButton.secondary} whitespace-nowrap`}>
              <Mail className="w-3.5 h-3.5" /> {t('reviewList.bar.mailPurchaser', { count: b.needMail.length })}
            </button>
          )}
          {b.forPoRequest.length > 0 && (
            <button type="button" onClick={() => p.onRequest('ACTIVE_PRICE')} className={`${selectionButton.secondary} whitespace-nowrap`}>
              <Mail className="w-3.5 h-3.5" /> {t('reviewList.bar.requestActivePrice', { count: b.forPoRequest.length })}
            </button>
          )}
          {checkEms(b.forPrice.length || p.count)}
        </>
      ) : p.groupIssue === 'QUOTE' ? (
        <>
          {b.needEms.length > 0 && (
            <button type="button" onClick={p.onEmsRequest} className={`${selectionButton.primary} whitespace-nowrap`}>
              <Zap className="w-3.5 h-3.5" /> {t('reviewList.bar.requestEms', { count: b.needEms.length })}
            </button>
          )}
          {b.needAskAssign.length > 0 && (
            <button type="button" onClick={() => p.onRequest('ASSIGN')} className={`${selectionButton.primary} whitespace-nowrap`}>
              <Mail className="w-3.5 h-3.5" /> {t('reviewList.bar.askAssign', { count: b.needAskAssign.length })}
            </button>
          )}
          {b.assignWaiting.length > 0 && (
            <span className="px-2 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
              {t('reviewList.activeWaiting', { count: b.assignWaiting.length })}
            </span>
          )}
          {b.needMail.length > 0 && (
            <button type="button" onClick={() => p.onRequest('QUOTE')} className={`${selectionButton.secondary} whitespace-nowrap`}>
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
          {b.forActiveWaiting.length > 0 && (
            <span className="px-2 py-1 rounded-md text-[11px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
              {t('reviewList.activeWaiting', { count: b.forActiveWaiting.length })}
            </span>
          )}
          {checkEms(b.forEms.length)}
        </>
      ) : p.isPoRequest ? (
        <>
          {checkEms(p.count)}
          {p.poCheckFilter === 'DISUSE' ? (
            <button type="button" onClick={p.onNotify} className={`${selectionButton.primary} whitespace-nowrap`}>
              <Mail className="w-3.5 h-3.5" /> {t('reviewList.bar.requestEc', { count: p.count })}
            </button>
          ) : p.poCheckFilter === 'TRANSFER' ? (
            <button type="button" onClick={p.onNotify} className={`${selectionButton.primary} whitespace-nowrap`}>
              <Zap className="w-3.5 h-3.5" /> {t('reviewList.bar.requestTransfer', { count: p.count })}
            </button>
          ) : p.poCheckFilter === 'PO_OPT' ? (
            <button type="button" onClick={p.onNotify} className={`${selectionButton.primary} whitespace-nowrap`}>
              <Zap className="w-3.5 h-3.5" /> {t('reviewList.bar.requestInternalPo', { count: p.count })}
            </button>
          ) : p.poCheckFilter === 'UNCHECKED' ? null : (p.poReadyCount ?? b.forPoRequest.length) > 0 ? (
            <button type="button" onClick={p.onPoRequest} className={`${selectionButton.primary} whitespace-nowrap`}>
              <Zap className="w-3.5 h-3.5" /> {t('reviewList.bar.poRequest', { count: p.poReadyCount ?? b.forPoRequest.length })}
            </button>
          ) : (
            <button type="button" onClick={p.onNotify} className={`${selectionButton.secondary} whitespace-nowrap`}>
              <Mail className="w-3.5 h-3.5" /> {t('reviewList.bar.notify')}
            </button>
          )}
        </>
      ) : p.isAppraisal ? (
        <>
          {p.onExportSelectedCost && (
            <button type="button" onClick={p.onExportSelectedCost} className={`${selectionButton.primary} whitespace-nowrap`}>
              {t('reviewList.costExchange.exportBtn')} ({p.count})
            </button>
          )}
          {plan.toLeader + plan.final > 0 && (
            <button type="button" onClick={() => p.onConfirmApprove(true)} className={`${approveButton} whitespace-nowrap`}>
              <Check className="w-3.5 h-3.5" />{' '}
              {t(plan.final === 0 ? 'reviewList.bar.approveToAppraisal' : plan.toLeader === 0 ? 'reviewList.bar.approveFinal' : 'reviewList.bar.approve', {
                count: plan.toLeader + plan.final,
              })}
            </button>
          )}
          <button type="button" onClick={p.onNotify} className={`${selectionButton.secondary} whitespace-nowrap`}>
            <Mail className="w-3.5 h-3.5" /> {t('reviewList.bar.notify')}
          </button>
        </>
      ) : (
        <>
          {!p.isPrep && plan.toLeader + plan.final > 0 && (
            <button type="button" onClick={() => p.onConfirmApprove(true)} className={`${approveButton} whitespace-nowrap`}>
              <Check className="w-3.5 h-3.5" />{' '}
              {t(plan.final === 0 ? 'reviewList.bar.approveToAppraisal' : plan.toLeader === 0 ? 'reviewList.bar.approveFinal' : 'reviewList.bar.approve', {
                count: plan.toLeader + plan.final,
              })}
            </button>
          )}
          {!p.isPrep && b.forPoRequest.length > 0 && (
            <button type="button" onClick={p.onPoRequest} className={`${selectionButton.primary} whitespace-nowrap`}>
              <Zap className="w-3.5 h-3.5" /> {t('reviewList.bar.poRequest', { count: b.forPoRequest.length })}
            </button>
          )}
          {!p.isPrep && b.forReassign.length > 0 && (
            <button type="button" onClick={p.onReassign} className={`${selectionButton.secondary} whitespace-nowrap`}>
              <UserCheck className="w-3.5 h-3.5" /> {t('reviewList.bar.reassign', { count: b.forReassign.length })}
            </button>
          )}
          {!p.isPrep && checkEms(b.forEms.length)}
          {!p.isPrep && b.forWithdraw.length > 0 && (
            <button type="button" onClick={p.onBackToRegistration} className={`${selectionButton.primary} whitespace-nowrap`}>
              <Undo2 className="w-3.5 h-3.5" /> {t('reviewList.bar.backToRegistration', { count: b.forWithdraw.length })}
            </button>
          )}
          {!p.isPrep && (
            <button type="button" onClick={p.onNotify} className={`${selectionButton.secondary} whitespace-nowrap`}>
              <Mail className="w-3.5 h-3.5" /> {t('reviewList.bar.notify')}
            </button>
          )}
          {p.isPrep && b.forMarkOver.length > 0 && (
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
              <button type="button" onClick={p.onMarkOver} disabled={!p.overReason.trim()} className={`${selectionButton.secondary} whitespace-nowrap disabled:opacity-40`}>
                {t('reviewList.bar.markOver', { count: b.forMarkOver.length })}
              </button>
            </span>
          )}
          {p.isPrep && b.forReclassify.length > 0 && (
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
              <button type="button" onClick={p.onReclassify} disabled={!p.reasonGroup.trim()} className={`${selectionButton.secondary} whitespace-nowrap disabled:opacity-40`}>
                {t('reviewList.bar.setGroup', { count: b.forReclassify.length })}
              </button>
            </span>
          )}
        </>
      )}
    </SelectionBar>
  );
};
