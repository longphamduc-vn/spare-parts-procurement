import React from 'react';
import { CheckCircle2, MessageSquare, ThumbsDown, ThumbsUp, UserCog, Users, Wallet, XCircle } from 'lucide-react';
import { useProcurement } from '../../context/ProcurementContext';
import { useLanguage } from '../../context/LanguageContext';
import { buttonClass, inputClass, labelClass } from '../common/Drawer';
import { chip } from '../replenishment/CartLineDetail';
import type { RequisitionItem, ReviewAction, ReviewField, ReviewStage, StageOutcome } from '../../types/requisition';
import { REVIEW_FIELDS, appraisalBlocker } from '../../utils/review';
import type { DecisionForm, DecisionMode, RunReview, SetDecisionForm } from './reviewDecision';

const OUTCOMES: StageOutcome[] = ['APPROVE', 'CHANGES', 'REJECT'];
const box = 'space-y-2 p-2.5 rounded-lg bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-800';

/** What every decision form gets from the panel. */
export interface DecisionProps {
  req: RequisitionItem;
  form: DecisionForm;
  set: SetDecisionForm;
  run: RunReview;
}

const FieldChips: React.FC<{ fields: ReviewField[]; set: SetDecisionForm }> = ({ fields, set }) => {
  const { t } = useLanguage();
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label={t('reviewPanel.fieldsToCorrect')}>
      {REVIEW_FIELDS.map((f) => (
        <button
          key={f.id}
          type="button"
          aria-pressed={fields.includes(f.id)}
          onClick={() => set({ fields: fields.includes(f.id) ? fields.filter((x) => x !== f.id) : [...fields, f.id] })}
          className={chip(fields.includes(f.id))}
        >
          {t(`reviewPanel.field.${f.id}`)}
        </button>
      ))}
    </div>
  );
};

/** Requestor: final confirmation after the leader review, or send it back. */
export const ConfirmBlock: React.FC<DecisionProps & { onOpen: (m: DecisionMode) => void }> = ({ req, form, set, run, onOpen }) => {
  const { t } = useLanguage();
  const d = req.leaderDecision;
  return (
    <div className="space-y-2 p-2.5 rounded-lg bg-blue-50/60 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900">
      <div className="font-bold">{t('reviewPanel.confirm.title')}</div>
      {d && (
        <p>
          {t('reviewPanel.confirm.approved', { who: d.by })}{' '}
          <b>
            {d.quantity ?? req.quantity} {req.unit}
          </b>
          {d.quantity !== undefined && d.quantity !== req.quantity && ` (${t('reviewPanel.confirm.youAsked', { qty: req.quantity })})`}
          {d.note && <> — {d.note}</>}
          <span className="text-slate-500 dark:text-slate-400">
            {' '}
            · {t('reviewPanel.confirm.enteredBy', { name: d.enteredBy })}
            {d.sessionCode && ` · ${t('reviewPanel.confirm.session', { code: d.sessionCode })}${d.sessionDate ? ` (${d.sessionDate})` : ''}`}
          </span>
        </p>
      )}
      <div className="flex gap-2">
        <button type="button" onClick={() => run('CONFIRM', {}, t('reviewPanel.toast.confirmed', { code: req.code }))} className={buttonClass.primary}>
          <ThumbsUp className="w-3.5 h-3.5" /> {t('reviewPanel.confirm.confirm')}
        </button>
        <button type="button" aria-pressed={form.mode === 'DISPUTE'} onClick={() => onOpen('DISPUTE')} className={buttonClass.secondary}>
          <ThumbsDown className="w-3.5 h-3.5" /> {t('reviewPanel.confirm.disagree')}
        </button>
      </div>
      {form.mode === 'DISPUTE' && (
        <div className="space-y-2">
          <textarea
            aria-label={t('reviewPanel.confirm.disagreeAria')}
            rows={2}
            value={form.note}
            onChange={(e) => set({ note: e.target.value })}
            className={inputClass}
            placeholder={t('reviewPanel.confirm.disagreePlaceholder')}
          />
          <button type="button" onClick={() => run('DISPUTE', { note: form.note }, t('reviewPanel.toast.sentBack', { code: req.code }))} className={buttonClass.primary}>
            {t('reviewPanel.confirm.sendBack')}
          </button>
        </div>
      )}
    </div>
  );
};

const RequestInfoForm: React.FC<DecisionProps & { stage: ReviewStage }> = ({ req, form, set, run, stage }) => {
  const { t } = useLanguage();
  return (
    <div className={box}>
      <span className={labelClass}>{t('reviewPanel.fieldsHint')}</span>
      <FieldChips fields={form.fields} set={set} />
      {(stage === 'LEADER' || stage === 'COST') && (
        <input
          aria-label={t('reviewPanel.ask.from')}
          value={form.onBehalfOf}
          onChange={(e) => set({ onBehalfOf: e.target.value })}
          className={inputClass}
          placeholder={stage === 'LEADER' ? t('reviewPanel.ask.fromLeader') : t('reviewPanel.ask.fromCost')}
        />
      )}
      <textarea
        aria-label={t('reviewPanel.ask.question')}
        rows={2}
        value={form.note}
        onChange={(e) => set({ note: e.target.value })}
        className={inputClass}
        placeholder={t('reviewPanel.ask.placeholder')}
      />
      <button
        type="button"
        onClick={() => run('REQUEST_INFO', { note: form.note, fields: form.fields, onBehalfOf: form.onBehalfOf }, t('reviewPanel.toast.asked', { code: req.code }))}
        className={buttonClass.primary}
      >
        {t('reviewPanel.ask.send')}
      </button>
      <p className="text-[11px] text-slate-500 dark:text-slate-400">{t('reviewPanel.ask.note')}</p>
    </div>
  );
};

const ApproveForm: React.FC<DecisionProps & { stage: ReviewStage }> = ({ req, form, set, run, stage }) => {
  const { currentUser, currentRole, lecReviewers } = useProcurement();
  const { t } = useLanguage();
  const limit = lecReviewers.find((r) => r.employeeId === currentUser.employeeId)?.approvalLimitUSD;
  const amount = form.approvedQty * req.estimatedPrice;
  const confirming = stage === 'LEC_CONFIRM';
  return (
    <div className={box}>
      <div className="flex items-end gap-2">
        <div>
          <label className={labelClass} htmlFor="rv-approved">
            {t('reviewPanel.approve.qty', { qty: req.quantity })}
          </label>
          <input
            id="rv-approved"
            type="number"
            min={1}
            max={req.quantity}
            value={form.approvedQty}
            onChange={(e) => set({ approvedQty: Number(e.target.value) })}
            className={`${inputClass} w-28 font-mono`}
          />
        </div>
        <div className="pb-1.5 font-mono">
          ${amount.toFixed(2)}
          {confirming && limit !== undefined && currentRole === 'APPROVER' && (
            <span className={amount > limit ? 'text-rose-600' : 'text-slate-500 dark:text-slate-400'}> / {t('reviewPanel.approve.limit', { amount: limit.toFixed(0) })}</span>
          )}
        </div>
      </div>
      <textarea
        aria-label={t('reviewPanel.approve.note')}
        rows={2}
        value={form.note}
        onChange={(e) => set({ note: e.target.value })}
        className={inputClass}
        placeholder={form.approvedQty < req.quantity ? t('reviewPanel.approve.lowerReason') : t('reviewPanel.approve.optional')}
      />
      <button
        type="button"
        onClick={() =>
          run(
            'APPROVE',
            { note: form.note, approvedQty: form.approvedQty },
            confirming ? t('reviewPanel.toast.approved', { code: req.code }) : t('reviewPanel.toast.toLeader', { code: req.code }),
          )
        }
        className={buttonClass.primary}
      >
        {confirming ? t('reviewPanel.approve.confirm') : t('reviewPanel.approve.toLeader')}
      </button>
    </div>
  );
};

/** LEC enters what the leader or the cost team decided outside the system. */
const StageDecisionForm: React.FC<DecisionProps> = ({ req, form, set, run }) => {
  const { t } = useLanguage();
  const leader = form.mode === 'LEADER';
  const save = () =>
    run(
      leader ? 'LEADER_DECISION' : 'COST_DECISION',
      {
        outcome: form.outcome,
        note: form.note,
        onBehalfOf: form.onBehalfOf,
        fields: form.fields,
        approvedQty: leader ? form.approvedQty : undefined,
        unitPrice: form.unitPrice ? Number(form.unitPrice) : undefined,
      },
      leader ? t('reviewPanel.toast.leaderSaved', { code: req.code }) : t('reviewPanel.toast.costSaved', { code: req.code }),
    );
  return (
    <div className={box}>
      <p className="text-[11px] text-slate-500 dark:text-slate-400">{leader ? t('reviewPanel.decision.leaderNote') : t('reviewPanel.decision.costNote')}</p>
      <div>
        <label className={labelClass} htmlFor="rv-who">
          {leader ? t('reviewPanel.decision.leader') : t('reviewPanel.decision.costMember')}
        </label>
        <input id="rv-who" value={form.onBehalfOf} onChange={(e) => set({ onBehalfOf: e.target.value })} className={inputClass} />
      </div>
      <div className="flex gap-1" role="radiogroup" aria-label={t('reviewPanel.decision.aria')}>
        {OUTCOMES.map((o) => (
          <button key={o} type="button" role="radio" aria-checked={form.outcome === o} onClick={() => set({ outcome: o })} className={chip(form.outcome === o)}>
            {t(`reviewPanel.outcome.${o}`)}
          </button>
        ))}
      </div>
      {leader && form.outcome === 'APPROVE' && (
        <div>
          <label className={labelClass} htmlFor="rv-leader-qty">
            {t('reviewPanel.decision.leaderQty', { qty: req.quantity })}
          </label>
          <input
            id="rv-leader-qty"
            type="number"
            min={1}
            max={req.quantity}
            value={form.approvedQty}
            onChange={(e) => set({ approvedQty: Number(e.target.value) })}
            className={`${inputClass} w-28 font-mono`}
          />
        </div>
      )}
      {!leader && form.outcome === 'APPROVE' && (
        <div>
          <label className={labelClass} htmlFor="rv-price">
            {t('reviewPanel.decision.price', { price: req.estimatedPrice.toFixed(2) })}
          </label>
          <input id="rv-price" type="number" min={0} step="0.01" value={form.unitPrice} onChange={(e) => set({ unitPrice: e.target.value })} className={`${inputClass} w-28 font-mono`} />
        </div>
      )}
      {form.outcome === 'CHANGES' && (
        <>
          <span className={labelClass}>{t('reviewPanel.fieldsHint')}</span>
          <FieldChips fields={form.fields} set={set} />
        </>
      )}
      <textarea
        aria-label={t('reviewPanel.decision.feedback')}
        rows={2}
        value={form.note}
        onChange={(e) => set({ note: e.target.value })}
        className={inputClass}
        placeholder={form.outcome === 'APPROVE' ? t('reviewPanel.decision.feedbackLowered') : t('reviewPanel.decision.feedbackRequired')}
      />
      <button type="button" onClick={save} className={buttonClass.primary}>
        {t('reviewPanel.decision.save')}
      </button>
    </div>
  );
};

const RejectForm: React.FC<DecisionProps> = ({ req, form, set, run }) => {
  const { t } = useLanguage();
  return (
    <div className={box}>
      <textarea
        aria-label={t('reviewPanel.rejectReason')}
        rows={2}
        value={form.note}
        onChange={(e) => set({ note: e.target.value })}
        className={inputClass}
        placeholder={t('reviewPanel.reasonRequired')}
      />
      <button type="button" onClick={() => run('REJECT', { note: form.note }, t('reviewPanel.toast.rejected', { code: req.code }))} className={buttonClass.danger}>
        {t('reviewPanel.confirmReject')}
      </button>
    </div>
  );
};

const ReassignForm: React.FC<DecisionProps> = ({ req, form, set, run }) => {
  const { lecReviewers } = useProcurement();
  const { t } = useLanguage();
  const reassign = () => {
    const r = lecReviewers.find((x) => x.employeeId === form.reviewerId);
    if (r) run('REASSIGN', { reviewer: { employeeId: r.employeeId, name: r.name } }, t('reviewPanel.toast.reassigned', { code: req.code, name: r.name }));
  };
  return (
    <div className="flex items-end gap-2 p-2.5 rounded-lg bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
      <div className="flex-1">
        <label className={labelClass} htmlFor="rv-reviewer">
          {t('reviewPanel.newReviewer')}
        </label>
        <select id="rv-reviewer" value={form.reviewerId} onChange={(e) => set({ reviewerId: e.target.value })} className={inputClass}>
          <option value="">{t('reviewPanel.choose')}</option>
          {lecReviewers
            .filter((r) => r.isActive && r.employeeId !== req.requestorEmployeeId)
            .map((r) => (
              <option key={r.id} value={r.employeeId}>
                {r.name}
                {req.processStep && r.assignedProcesses.includes(req.processStep) ? ` (${t('reviewPanel.handles', { process: req.processStep })})` : ''}
              </option>
            ))}
        </select>
      </div>
      <button type="button" disabled={!form.reviewerId} onClick={reassign} className={buttonClass.primary}>
        {t('reviewPanel.reassign')}
      </button>
    </div>
  );
};

/** LEC decisions: one button per allowed action, and the form of the one opened. */
export const LecDecisions: React.FC<DecisionProps & { actions: readonly ReviewAction[]; stage: ReviewStage; onOpen: (m: DecisionMode) => void }> = (props) => {
  const { req, form, run, actions, stage, onOpen } = props;
  const { t } = useLanguage();
  const blocker = stage === 'LEC' ? appraisalBlocker(req) : null;
  const toggle = (m: DecisionMode, icon: React.ReactNode, label: string, extra?: { disabled?: boolean; title?: string }) => (
    <button type="button" aria-pressed={form.mode === m} onClick={() => onOpen(m)} disabled={extra?.disabled} title={extra?.title} className={buttonClass.secondary}>
      {icon} {label}
    </button>
  );
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {actions.includes('START_REVIEW') && (
          <button type="button" onClick={() => run('START_REVIEW', {}, t('reviewPanel.toast.reviewing', { code: req.code }))} className={buttonClass.secondary}>
            {t('reviewPanel.start')}
          </button>
        )}
        {actions.includes('LEADER_DECISION') && toggle('LEADER', <Users className="w-3.5 h-3.5 text-blue-600" />, t('reviewPanel.enterLeader'))}
        {actions.includes('COST_DECISION') && toggle('COST', <Wallet className="w-3.5 h-3.5 text-blue-600" />, t('reviewPanel.enterCost'))}
        {actions.includes('APPROVE') &&
          toggle(
            'APPROVE',
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />,
            stage === 'LEC_CONFIRM' ? t('reviewPanel.confirmApprove') : t('reviewPanel.passToLeader'),
            { disabled: Boolean(blocker), title: blocker ?? undefined },
          )}
        {actions.includes('REQUEST_INFO') && toggle('REQUEST_INFO', <MessageSquare className="w-3.5 h-3.5" />, t('reviewPanel.requestInfo'))}
        {actions.includes('REJECT') && toggle('REJECT', <XCircle className="w-3.5 h-3.5 text-rose-600" />, t('reviewPanel.reject'))}
        {actions.includes('REASSIGN') && toggle('REASSIGN', <UserCog className="w-3.5 h-3.5" />, t('reviewPanel.reassign'))}
      </div>
      {form.mode === 'REQUEST_INFO' && <RequestInfoForm {...props} />}
      {form.mode === 'APPROVE' && <ApproveForm {...props} />}
      {(form.mode === 'LEADER' || form.mode === 'COST') && <StageDecisionForm {...props} />}
      {form.mode === 'REJECT' && <RejectForm {...props} />}
      {form.mode === 'REASSIGN' && <ReassignForm {...props} />}
    </div>
  );
};
