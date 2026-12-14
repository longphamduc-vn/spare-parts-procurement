import React, { useReducer, useState } from 'react';
import { SourcingBlock } from './SourcingBlock';
import { ReadinessChecklist } from './LecCheckView';
import { ClipboardCheck, Undo2 } from 'lucide-react';
import { useProcurement } from '../../context/ProcurementContext';
import { useMasterData } from '../../context/MasterDataContext';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../common/Toast';
import { buttonClass, inputClass, labelClass } from '../common/Drawer';
import { lookupQCode } from '../../data/nexacroItems';
import type { RequisitionItem } from '../../types/requisition';
import { allowedActions, editableFields, isOpenForReview, stageOf } from '../../utils/review';
import { SubstitutePicker } from '../qcode/SubstitutePicker';
import { usedGroups } from '../../utils/reasonGroups';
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
  const { currentUser, currentRole, reviewRequisition, demandReasons, teamsList, requisitions } = useProcurement();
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

  return (
    <section className="space-y-3" aria-label={t('progress.reviewTitle', 'Review')}>
      <h4 className="font-bold flex items-center gap-1.5">
        <ClipboardCheck className="w-3.5 h-3.5 text-blue-600" /> {t('progress.reviewTitle', 'Review')}
      </h4>
      <Stepper req={req} />
      <div className="grid grid-cols-3 gap-2 text-[11px]">
        <div>
          <span className={labelClass}>{t('reviewPanel.reviewer')}</span>
          {req.assignedReviewer ?? <span className="text-slate-500 dark:text-slate-400">{t('reviewPanel.notAssigned')}</span>}
        </div>
        <div>
          <span className={labelClass}>{t('reviewPanel.revision')}</span>
          {req.revision ?? 1}
        </div>
      </div>

      {/* LEC check: what is missing before the monthly appraisal, and the actions to get it. */}
      {lecCheck && (
        <ReadinessChecklist req={req}>
          <SourcingBlock req={req} actions={actions} lecName={currentUser.name} run={run} bare />
        </ReadinessChecklist>
      )}

      <CostOverviewCard req={req} />
      <MoqPoolNote req={req} />
      <ReviewStatusNotice req={req} />

      {actions.includes('CONFIRM') && <ConfirmBlock {...decision} onOpen={open} />}
      {actions.includes('RESUBMIT') && <ResubmitForm req={req} editable={editable} run={run} />}

      {/* Requestor or LEC: buy a substitute instead, until the PO request. */}
      {actions.includes('CHANGE_CODE') && (
        <details className="rounded-lg border border-slate-200 dark:border-slate-800 p-2" open={Boolean(req.substituteCode)}>
          <summary className="cursor-pointer text-xs font-bold text-slate-700 dark:text-slate-300">{t('reviewPanel.changeCode')}</summary>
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

      {/* LEC: over purchase mark and common reason, prepared for the leader review. */}
      {actions.includes('MARK_OVER') && (
        <OverPurchaseMark
          req={req}
          onMark={(over, reason) =>
            run('MARK_OVER', { overPurchase: over, note: reason }, over ? t('reviewPanel.toast.markedOver', { code: req.code }) : t('reviewPanel.toast.overCleared', { code: req.code }))
          }
        />
      )}

      {/* LEC: Active Code and quotation before the monthly appraisal. */}
      {!lecCheck && <SourcingBlock req={req} actions={actions} lecName={currentUser.name} run={run} />}

      {/* LEC: reason group for the monthly appraisal, from what the requestor wrote. */}
      {actions.includes('RECLASSIFY') && (
        <ReclassifyReason
          req={req}
          groups={usedGroups(requisitions)}
          demandLabel={demandReasons.find((d) => d.code === req.demandType)?.label}
          onReclassify={(to, note) => run('RECLASSIFY', { changes: { reasonGroup: to }, note }, t('reviewPanel.toast.grouped', { code: req.code, group: to }))}
        />
      )}

      {actions.some((a) => LEC_DECISIONS.includes(a)) && <LecDecisions {...decision} actions={actions} stage={stage} onOpen={open} />}

      {error && <p className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-semibold">{error}</p>}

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
        <button
          type="button"
          onClick={() => {
            if (window.confirm(t('reviewPanel.withdrawConfirm', { code: req.code }))) run('WITHDRAW', {}, t('reviewPanel.toast.withdrawn', { code: req.code }));
          }}
          className={buttonClass.danger}
        >
          <Undo2 className="w-3.5 h-3.5" /> {t('reviewPanel.withdraw')}
        </button>
      )}

      <ReviewHistory req={req} />
    </section>
  );
};
