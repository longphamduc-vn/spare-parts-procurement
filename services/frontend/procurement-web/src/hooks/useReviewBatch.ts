import type React from 'react';
import { useMemo, useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { useProcurement } from '../context/ProcurementContext';
import { useReplenishment } from '../context/ReplenishmentContext';
import { useToast } from '../components/common/Toast';
import { allowedActions, appraisalBlocker, stageOf, type Actor } from '../utils/review';
import { normalizeGroup } from '../utils/reasonGroups';
import { isRfqApprovedForMail, priceStep } from '../utils/lecCheck';
import { cartEntryFromRequisition } from '../utils/requisitionPurpose';
import type { ApplyToGroup, RequestMode } from '../components/progress/CodeIssuePanel';
import { useSourcingContacts } from '../components/setup/contacts/useSourcingContacts';
import { useEmsCheck } from './useEmsCheck';
import type { RequisitionItem } from '../types';
import type { ReviewAction } from '../types/requisition';

/**
 * Selection and batch actions of the requisitions list (LEC / admin): which rows are ticked,
 * which of them each batch button acts on, and the handlers. Batch actions only touch rows
 * that are still visible: a filter change cannot act on hidden rows.
 */
export function useReviewBatch(
  filteredItems: readonly RequisitionItem[],
  groupIssue: 'ACTIVE_CODE' | 'QUOTE' | null,
  actor: Actor,
  reasonGroups: string[],
) {
  const { t } = useLanguage();
  const { lecReviewers, batchSystemRequest, batchSendEmail, reviewRequisition, setActiveView } = useProcurement();
  const { cart, addToCart } = useReplenishment();
  const notify = useToast();

  const [selectedReqIds, setSelectedReqIds] = useState<Set<string>>(new Set());
  const [confirmApprove, setConfirmApprove] = useState(false);
  const [reassignOpen, setReassignOpen] = useState(false);
  const [reassignId, setReassignId] = useState(lecReviewers.find((r) => r.isActive)?.employeeId ?? '');
  const [requestMode, setRequestMode] = useState<RequestMode | null>(null);
  const [batchOverReason, setBatchOverReason] = useState('');
  const [batchReason, setBatchReason] = useState('');
  const { contacts } = useSourcingContacts();

  const selectedVisible = filteredItems.filter((r) => selectedReqIds.has(r.id));
  const selectedIds = selectedVisible.map((r) => r.id);
  const allVisibleSelected = filteredItems.length > 0 && selectedVisible.length === filteredItems.length;

  const toggleOne = (id: string) =>
    setSelectedReqIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const clearSelection = () => {
    setSelectedReqIds(new Set());
    setConfirmApprove(false);
  };
  const toggleAll = () => (allVisibleSelected ? clearSelection() : setSelectedReqIds(new Set(filteredItems.map((r) => r.id))));

  const report = (doneMsg: string, errors: string[]) =>
    notify(errors.length ? t('reviewList.toast.refused', { message: doneMsg, count: errors.length, first: errors[0] }) : doneMsg);

  const runEach = (fn: (r: RequisitionItem) => string | null, list: readonly RequisitionItem[] = selectedVisible) => {
    const errors: string[] = [];
    let done = 0;
    for (const r of list) {
      const err = fn(r);
      if (err) errors.push(`${r.code}: ${err}`);
      else done++;
    }
    return { done, errors };
  };

  // Batch buttons show only for the step the selected requisitions are in, and act only on those.
  const withAction = (a: ReviewAction) => selectedVisible.filter((r) => allowedActions(r, actor).includes(a));
  const forReassign = withAction('REASSIGN');
  const forWithdraw = withAction('WITHDRAW');
  const forMarkOver = withAction('MARK_OVER');
  const forReclassify = withAction('RECLASSIFY');
  const forPoRequest = selectedVisible.filter((r) => r.status === 'APPROVED' && !r.systemRequested);
  // LEC check: Active Code / price still to come. Exclude already-REQUESTED Active Code to prevent duplicate mails.
  const forActive = withAction('ACTIVE_CODE').filter((r) => r.activeCode?.status === 'NEEDED');
  const forActiveWaiting = withAction('ACTIVE_CODE').filter((r) => r.activeCode?.status === 'REQUESTED');
  const forPrice = withAction('QUOTE').filter((r) => r.quote && r.quote.status !== 'RECEIVED');
  const atStep = (...steps: string[]) => forPrice.filter((r) => steps.includes(priceStep(r.quote)));
  const needAssign = atStep('ASSIGN');
  const needAskAssign = needAssign.filter((r) => !r.quote?.assignAskedAt);
  const assignWaiting = needAssign.filter((r) => Boolean(r.quote?.assignAskedAt));
  const needEms = atStep('EMS');
  const needMail = forPrice.filter((r) => isRfqApprovedForMail(r.quote));
  const forEms = withAction('ACTIVE_CODE').filter((r) => (r.activeCode && r.activeCode.status !== 'ACTIVE') || (r.quote && r.quote.status !== 'RECEIVED'));
  const requestReqs: Record<RequestMode, RequisitionItem[]> = { ACTIVE_CODE: forActive, ASSIGN: needAskAssign, QUOTE: needMail, ACTIVE_PRICE: forPoRequest };

  // LEC check by code: one action for every requisition of a Q-code with the same problem.
  const applyToGroup: ApplyToGroup = (reqs, action, payload, done) => {
    const { done: n, errors } = runEach((r) => reviewRequisition(r.id, action, payload), reqs);
    report(done(n), errors);
  };

  const handleEmsRequest = () => {
    const { done, errors } = runEach((r) => reviewRequisition(r.id, 'QUOTE', { quoteStep: 'EMS_REQUEST' }), needEms);
    report(t('reviewList.toast.emsRequested', { count: done }), errors);
  };

  // Check EMS (Refresh EMS) on the requisitions of the step: purchaser, RFQ status, price, Active Code.
  const { checkingEms, checkEms } = useEmsCheck(contacts, report);
  const handleCheckEms = () =>
    checkEms(
      groupIssue === 'QUOTE' ? forPrice : groupIssue === 'ACTIVE_CODE' ? forEms.filter((r) => r.activeCode && r.activeCode.status !== 'ACTIVE') : forEms,
      groupIssue,
    );

  const handleReassign = (e: React.FormEvent) => {
    e.preventDefault();
    const reviewer = lecReviewers.find((r) => r.employeeId === reassignId);
    if (!reviewer) return;
    const { done, errors } = runEach((r) => reviewRequisition(r.id, 'REASSIGN', { reviewer: { employeeId: reviewer.employeeId, name: reviewer.name } }), forReassign);
    report(t('reviewList.toast.reassigned', { count: done, name: reviewer.name }), errors);
    setReassignOpen(false);
    clearSelection();
  };

  // A PO request goes to EMS only after the final approval, and only once; the caller may narrow
  // the list (Request PO sends only the rows whose EMS check is OK).
  const handleSystemRequest = (list: readonly RequisitionItem[] = forPoRequest) => {
    if (list.length) batchSystemRequest(list.map((r) => r.id));
    notify(t('reviewList.toast.poSent', { count: list.length }));
    clearSelection();
  };

  const handleSendEmail = () => {
    batchSendEmail(selectedIds, 'Procurement status update');
    notify(t('reviewList.toast.notified', { count: selectedIds.length }));
    clearSelection();
  };

  const handleBackToRegistration = () => {
    if (!forWithdraw.length) return;
    if (!window.confirm(t('reviewList.bar.backToRegistrationConfirm', { count: forWithdraw.length }))) return;
    const entries = [];
    const errors: string[] = [];
    let done = 0;
    const usedRuleIds = new Set(cart.map((l) => l.ruleId).filter(Boolean));
    for (const r of forWithdraw) {
      const err = reviewRequisition(r.id, 'WITHDRAW', { note: 'Returned to Registration for editing' });
      if (err) {
        errors.push(`${r.code}: ${err}`);
      } else {
        const entry = cartEntryFromRequisition(r);
        if (entry.ruleId && usedRuleIds.has(entry.ruleId)) entry.ruleId = undefined;
        else if (entry.ruleId) usedRuleIds.add(entry.ruleId);
        entries.push(entry);
        done++;
      }
    }
    if (entries.length) addToCart(entries);
    report(t('reviewList.toast.returnedToRegistration', { count: done }), errors);
    clearSelection();
    if (entries.length) setActiveView('purchase-prep');
  };

  const handleMarkOver = () => {
    const reason = batchOverReason.trim();
    if (!reason) return;
    const { done, errors } = runEach((r) => reviewRequisition(r.id, 'MARK_OVER', { overPurchase: true, note: reason }), forMarkOver);
    report(t('reviewList.toast.markedOver', { count: done, reason }), errors);
    setBatchOverReason('');
    clearSelection();
  };

  const handleReclassify = () => {
    const group = normalizeGroup(batchReason, reasonGroups);
    if (!group) return;
    const { done, errors } = runEach((r) => (r.reasonGroup === group ? null : reviewRequisition(r.id, 'RECLASSIFY', { changes: { reasonGroup: group } })), forReclassify);
    report(t('reviewList.toast.grouped', { group, count: done }), errors);
    setBatchReason('');
    clearSelection();
  };

  // "Approve" moves each requisition one review step on: LEC review -> leader review, LEC confirm -> approved.
  const approvePlan = useMemo(() => {
    // Into the monthly appraisal only when ready (Active Code, price).
    const ok = selectedVisible.filter((r) => allowedActions(r, actor).includes('APPROVE') && !(stageOf(r) === 'LEC' && appraisalBlocker(r)));
    return {
      toLeader: ok.filter((r) => stageOf(r) !== 'LEC_CONFIRM').length,
      final: ok.filter((r) => stageOf(r) === 'LEC_CONFIRM').length,
      notAllowed: selectedVisible.length - ok.length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on what decides the plan: ids, statuses, stages and the user
  }, [selectedVisible.map((r) => `${r.id}:${r.status}:${r.reviewStage}`).join(','), actor.role, actor.employeeId]);

  const handleApprove = () => {
    const before = new Map(selectedVisible.map((r) => [r.id, stageOf(r)]));
    let toLeader = 0;
    let final = 0;
    const errors: string[] = [];
    for (const r of selectedVisible) {
      if (!allowedActions(r, actor).includes('APPROVE')) continue;
      const err = reviewRequisition(r.id, 'APPROVE', {});
      if (err) errors.push(`${r.code}: ${err}`);
      else if (before.get(r.id) === 'LEC_CONFIRM') final++;
      else toLeader++;
    }
    report(t('reviewList.toast.approved', { toLeader, final }), errors);
    clearSelection();
  };

  return {
    selection: { selectedReqIds, selectedVisible, allVisibleSelected, toggleOne, toggleAll, clearSelection },
    batch: { needAskAssign, assignWaiting, needEms, needMail, forPrice, forActive, forActiveWaiting, forEms, forReassign, forWithdraw, forPoRequest, forMarkOver, forReclassify, approvePlan },
    confirmApprove,
    setConfirmApprove,
    requestMode,
    setRequestMode,
    requestReqs,
    applyToGroup,
    batchOverReason,
    setBatchOverReason,
    batchReason,
    setBatchReason,
    reassign: { open: reassignOpen, setOpen: setReassignOpen, reviewerId: reassignId, setReviewerId: setReassignId, submit: handleReassign },
    checkingEms,
    handlers: { handleEmsRequest, handleCheckEms, handleSystemRequest, handleSendEmail, handleBackToRegistration, handleMarkOver, handleReclassify, handleApprove },
  };
}
