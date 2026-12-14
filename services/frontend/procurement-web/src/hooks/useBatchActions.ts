import { useCallback, useMemo } from 'react';
import type { RequisitionItem, RequisitionStatus, UserProfile } from '../types';
import type { RequisitionFeedback } from '../types/requisition';
import { applyBatchNote, type BatchChange } from '../utils/batchNotes';

type SetRequisitions = React.Dispatch<React.SetStateAction<RequisitionItem[]>>;
type UpdateStatus = (id: string, status: RequisitionStatus, note?: string) => string | null;

/** LEC batch actions on requisitions: each writes a note on every requisition it changes. */
export function useBatchActions(setRequisitions: SetRequisitions, currentUser: UserProfile, updateStatus: UpdateStatus) {
  const batchNote = useCallback(
    (ids: string[], kind: string, actionTaken: RequisitionFeedback['actionTaken'], change: BatchChange) =>
      setRequisitions((prev) => applyBatchNote(prev, ids, currentUser, kind, actionTaken, change)),
    [setRequisitions, currentUser],
  );

  const notes = useMemo(() => ({
    batchAssignReviewer: (reqIds: string[], reviewerName: string, reviewerId: string) =>
      batchNote(reqIds, 'assign', 'REQUEST_INFO', () => ({
        patch: { assignedReviewer: reviewerName, assignedReviewerEmployeeId: reviewerId, quotationStatus: 'IN_PROGRESS' },
        message: `[Batch Assignment] Assigned to technical reviewer ${reviewerName} (${reviewerId}) for quotation audit.`,
      })),
    batchSystemRequest: (reqIds: string[]) =>
      batchNote(reqIds, 'sys', 'PROVIDE_INFO', () => {
        const sysId = `EMS-REQ-${Math.floor(100000 + Math.random() * 900000)}`;
        return {
          patch: { systemRequested: true, systemRequestId: sysId, systemRequestedAt: new Date().toISOString() },
          message: `[System Request] Dispatched to factory ERP/EMS system with reference ID #${sysId}.`,
        };
      }),
    batchSendEmail: (reqIds: string[], subject?: string) =>
      batchNote(reqIds, 'mail', 'PROVIDE_INFO', (r) => ({
        patch: { emailNotified: true, emailNotifiedAt: new Date().toISOString() },
        message: `[Email Notification] Priority notification dispatched to ${r.requestorName || 'Requestor'} regarding ${subject || 'expedited review status'}.`,
      })),
    batchAddToMonthlyAppraisal: (reqIds: string[], month: string = new Date().toISOString().slice(0, 7)) =>
      batchNote(reqIds, 'appr', 'REQUEST_INFO', () => ({
        patch: { monthlyAppraisal: true, monthlyAppraisalMonth: month },
        message: `[Monthly Appraisal] Item scheduled for ${month} Monthly Equipment & CAPEX Committee Appraisal.`,
      })),
  }), [batchNote]);

  /** Batch decision: each requisition goes through the review rules; refused ones are reported. */
  const batchUpdateStatus = (reqIds: string[], status: RequisitionStatus, note: string): { done: number; errors: string[] } => {
    const errors: string[] = [];
    let done = 0;
    for (const id of reqIds) {
      const err = updateStatus(id, status, note);
      if (err) errors.push(err);
      else done++;
    }
    return { done, errors };
  };

  return { ...notes, batchUpdateStatus };
}
