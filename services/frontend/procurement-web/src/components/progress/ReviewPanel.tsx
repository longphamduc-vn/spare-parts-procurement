import React, { useReducer, useState } from 'react';
import { SourcingBlock } from './SourcingBlock';
import { ReadinessChecklist } from './LecCheckView';
import { Undo2 } from 'lucide-react';
import { useProcurement } from '../../context/ProcurementContext';
import { useReplenishment } from '../../context/ReplenishmentContext';
import { useMasterData } from '../../context/MasterDataContext';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../common/Toast';
import { buttonClass, inputClass } from '../common/Drawer';
import { lookupQCode } from '../../data/nexacroItems';
import type { RequisitionItem } from '../../types/requisition';
import { allowedActions, editableFields, isOpenForReview, stageOf } from '../../utils/review';
import { SubstitutePicker } from '../qcode/SubstitutePicker';
import { usedGroups } from '../../utils/reasonGroups';
import { cartEntryFromRequisition } from '../../utils/requisitionPurpose';
import { CostOverviewCard } from './CostOverviewCard';
import { OverPurchaseMark, ReclassifyReason, Stepper } from './ReviewPanelParts';
import { AFTER_RUN, LEC_DECISIONS, decisionReducer, fieldIssuesOf, initialDecision, type DecisionMode, type RunReview } from './reviewDecision';
import { ConfirmBlock, LecDecisions } from './ReviewDecisionForms';
import { MoqPoolNote, ReviewHistory, ReviewStatusNotice } from './ReviewNotices';
import { ResubmitForm } from './ResubmitForm';

/**
 * Review between the requestor and LEC on one requisition: who reviews it,
 * what LEC asked, the requestor's corrections (validated like the registration
 * form), decisions, comments and the full history.
 */
export const ReviewPanel: React.FC<{ req: RequisitionItem }> = ({ req }) => {
  const { currentUser, currentRole, reviewRequisition, demandReasons, teamsList, requisitions, setActiveView } = useProcurement();
  const { cart, addToCart } = useReplenishment();
  const { linkProblems } = useMasterData();
  const { t } = useLanguage();
  const notify = useToast();
  const actor = { employeeId: currentUser.employeeId, name: currentUser.name, role: currentRole };
  const actions = allowedActions(req, actor);
  const editable = editableFields(req, actor);
  const stage = stageOf(req);

  const [form, setForm] = useReducer(decisionReducer, req.approvedQuantity ?? req.quantity, initialDecision);
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | null>(null);

  const run: RunReview = (action, payload, done) => {
    const item = req.itemCode ? lookupQCode(req.itemCode) : null;
    const validate =
      action === 'RESUBMIT'
        ? (r: RequisitionItem) =>
            fieldIssuesOf(r, item, editable, { demandReasons, linkProblems })
              .filter((i) => i.level === 'BLOCK')
              .map((i) => i.message)
        : undefined;
    const err = reviewRequisition(req.id, action, payload, validate);
    setError(err);
    if (err) return false;
    notify(done);
    setForm(AFTER_RUN);
    setComment('');
    return true;
  };

  const open = (m: DecisionMode) => {
    const teamLead = teamsList.find((tm) => tm.id === req.team)?.leadName ?? '';
    setForm({
      mode: form.mode === m ? null : m,
      approvedQty: req.approvedQuantity ?? req.quantity,
      onBehalfOf: m === 'LEADER' ? teamLead : m === 'COST' ? t('reviewPanel.decision.costTeam') : '',
    });
    setError(null);
  };
  const decision = { req, form, set: setForm, run };
  const lecCheck = stage === 'LEC' && isOpenForReview(req.status);
  const waitingForRequestor = req.status === 'FEEDBACK_PENDING' || stage === 'REQUESTOR_CONFIRM';
  // Show Over purchase / Reason group directly when in Prep meeting (LEADER stage), or when already set.
  const hasPrep = (actions.includes('MARK_OVER') || actions.includes('RECLASSIFY')) && (!lecCheck || Boolean(req.overPurchase) || Boolean(req.reasonGroup));
  const historyCount = req.reviewHistory?.length ?? 0;

  return (
    <section className="space-y-3" aria-label={t('progress.reviewTitle', 'Review')}>
      <div className="space-y-1.5">
        <Stepper req={req} />
        <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500 dark:text-slate-400">
          <span>
            {t('reviewPanel.reviewer')}:{' '}
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              {req.assignedReviewer ?? t('reviewPanel.notAssigned')}
            </span>
          </span>
          <span aria-hidden>·</span>
          <span>
            {t('reviewPanel.revision')} <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">{req.revision ?? 1}</span>
          </span>
        </div>
      </div>

      {/* LEC check: what is missing before the monthly appraisal, and the actions to get it. */}
      {lecCheck && (
        <ReadinessChecklist req={req}>
          <SourcingBlock req={req} actions={actions} lecName={currentUser.name} run={run} bare />
        </ReadinessChecklist>
      )}

      <ReviewStatusNotice req={req} />

      {actions.includes('CONFIRM') && <ConfirmBlock {...decision} onOpen={open} />}
      {actions.includes('RESUBMIT') && <ResubmitForm req={req} editable={editable} run={run} />}

      {/* LEC: Active Code and quotation when outside the initial check and not waiting on requestor. */}
      {!lecCheck && !waitingForRequestor && <SourcingBlock req={req} actions={actions} lecName={currentUser.name} run={run} />}

      {actions.some((a) => LEC_DECISIONS.includes(a)) && <LecDecisions {...decision} actions={actions} stage={stage} onOpen={open} />}

      {error && <p className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-semibold">{error}</p>}

      {/* Secondary details collapsed by default so the review decision stays front and center. */}
      <div className="space-y-2 pt-1 border-t border-slate-100 dark:border-slate-800">
        {hasPrep && (
          <details className="rounded-lg border border-slate-200 dark:border-slate-800 p-2" open={!lecCheck}>
            <summary className="cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t('lecOverview.reasonGroup')} / {t('lecOverview.overPurchase')}
            </summary>
            <div className="pt-2 space-y-2">
              {actions.includes('MARK_OVER') && (
                <OverPurchaseMark
                  req={req}
                  onMark={(over, reason) =>
                    run('MARK_OVER', { overPurchase: over, note: reason }, over ? t('reviewPanel.toast.markedOver', { code: req.code }) : t('reviewPanel.toast.overCleared', { code: req.code }))
                  }
                />
              )}
              {actions.includes('RECLASSIFY') && (
                <ReclassifyReason
                  req={req}
                  groups={usedGroups(requisitions)}
                  demandLabel={demandReasons.find((d) => d.code === req.demandType)?.label}
                  onReclassify={(to, note) => run('RECLASSIFY', { changes: { reasonGroup: to }, note }, t('reviewPanel.toast.grouped', { code: req.code, group: to }))}
                />
              )}
            </div>
          </details>
        )}

        <details className="rounded-lg border border-slate-200 dark:border-slate-800 p-2" open={Boolean(req.costSavingUSD)}>
          <summary className="cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-300">
            {t('reviewPanel.costMoq')}
          </summary>
          <div className="pt-2 space-y-2">
            <CostOverviewCard req={req} />
            <MoqPoolNote req={req} />
          </div>
        </details>

        {/* Requestor or LEC: buy a substitute instead, until the PO request. */}
        {actions.includes('CHANGE_CODE') && (
          <details className="rounded-lg border border-slate-200 dark:border-slate-800 p-2" open={Boolean(req.substituteCode)}>
            <summary className="cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-300">{t('reviewPanel.changeCode')}</summary>
            <div className="pt-2">
              <SubstitutePicker
                idPrefix={`rv-${req.id}`}
                code={req.itemCode ?? req.code}
                replacedCode={req.substituteCode}
                relation={req.substituteType}
                reason={req.substituteReason}
                onSwitch={(newCode, relation, reason) => run('CHANGE_CODE', { newCode, relation, note: reason }, t('reviewPanel.toast.nowBuys', { code: req.code, newCode }))}
                onRevert={() =>
                  run(
                    'CHANGE_CODE',
                    { newCode: req.substituteCode, relation: 'CUSTOM', note: t('reviewPanel.toast.backNote', { code: req.substituteCode }) },
                    t('reviewPanel.toast.backTo', { code: req.code, newCode: req.substituteCode }),
                  )
                }
              />
            </div>
          </details>
        )}

        <details className="rounded-lg border border-slate-200 dark:border-slate-800 p-2">
          <summary className="cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-300">
            {t('reviewPanel.history')} {historyCount > 0 ? `(${historyCount})` : ''}
          </summary>
          <div className="pt-2">
            <ReviewHistory req={req} />
          </div>
        </details>
      </div>

      {/* Comments for everyone involved; they never change the status. */}
      {actions.includes('COMMENT') && (
        <div className="flex items-end gap-2">
          <textarea
            aria-label={t('reviewPanel.comment')}
            rows={1}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            className={`${inputClass} flex-1`}
            placeholder={t('reviewPanel.commentPlaceholder')}
          />
          <button type="button" disabled={!comment.trim()} onClick={() => run('COMMENT', { note: comment }, t('reviewPanel.toast.comment'))} className={buttonClass.secondary}>
            {t('reviewPanel.send')}
          </button>
        </div>
      )}
      {actions.includes('WITHDRAW') && (
        <div className="flex flex-wrap items-center justify-end gap-4">
          <button
            type="button"
            onClick={() => {
              if (!window.confirm(t('reviewPanel.backToRegistrationConfirm', { code: req.code }))) return;
              const entry = cartEntryFromRequisition(req);
              if (entry.ruleId && cart.some((l) => l.ruleId === entry.ruleId)) entry.ruleId = undefined;
              if (!run('WITHDRAW', { note: 'Returned to Registration for editing' }, t('reviewPanel.backToRegistrationDone', { code: req.code }))) return;
              addToCart([entry]);
              setActiveView('purchase-prep');
            }}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:underline dark:text-blue-400"
          >
            <Undo2 className="w-3 h-3" /> {t('reviewPanel.backToRegistration')}
          </button>
          <button
            type="button"
            onClick={() => {
              if (window.confirm(t('reviewPanel.withdrawConfirm', { code: req.code }))) run('WITHDRAW', {}, t('reviewPanel.toast.withdrawn', { code: req.code }));
            }}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 hover:underline dark:text-rose-400"
          >
            <Undo2 className="w-3 h-3" /> {t('reviewPanel.withdraw')}
          </button>
        </div>
      )}
    </section>
  );
};
