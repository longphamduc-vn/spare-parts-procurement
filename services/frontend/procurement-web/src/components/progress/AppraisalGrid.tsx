import React, { useMemo } from 'react';
import { DataGrid } from '../grid/DataGrid';
import type { GridChanges, GridColumn, GridSaveError } from '../grid/types';
import type { DemandReasonConfig, RequisitionItem, ReviewAction } from '../../types/requisition';
import type { ReviewPayload } from '../../utils/review';
import { processKey } from '../../utils/sgTarget';
import { normalizeGroup, requestorText } from '../../utils/reasonGroups';

type Review = (id: string, action: ReviewAction, payload: ReviewPayload) => string | null;

/** Applies the grid changes through the review rules; returns the refused rows and why. */
export function saveAppraisal({ upserts, deletes }: GridChanges, reqs: readonly RequisitionItem[], review: Review, groups: readonly string[] = []): GridSaveError[] {
  const known = [...groups];
  const errors: GridSaveError[] = deletes.map((key) => ({ key, field: null, message: 'Rows are not deleted here: requisitions stay in the appraisal' }));
  for (const { draft, key, isNew } of upserts) {
    const req = reqs.find((r) => r.code === key);
    if (isNew || !req) {
      errors.push({ key, field: null, message: 'Only the requisitions listed can be edited' });
      continue;
    }
      // A typed name joins a group in use with the same name (other case or spaces).
    const group = normalizeGroup(String(draft.group ?? ''), known);
    if (group && !known.includes(group)) known.push(group);
    if (group && group !== (req.reasonGroup ?? '')) {
      const err = review(req.id, 'RECLASSIFY', { changes: { reasonGroup: group } });
      if (err) errors.push({ key, field: 'group', message: err });
    }
    const over = draft.over === true;
    const reason = String(draft.overReason ?? '').trim();
    if (over !== Boolean(req.overPurchase) || (over && reason !== (req.overPurchaseReason ?? ''))) {
      const err = review(req.id, 'MARK_OVER', { overPurchase: over, note: over ? reason : undefined });
      if (err) errors.push({ key, field: over ? 'overReason' : 'over', message: err });
    }
  }
  return errors;
}

/**
 * Appraisal preparation as a spreadsheet: one row per requisition, LEC reads what the requestor
 * entered (demand reason, problem, situation) and sets the reason group,
 * marks over purchases and their reason, for many rows at once (type, pick, paste), then saves.
 * Saving goes through the review rules (RECLASSIFY, MARK_OVER): history and permissions apply,
 * and a refused row is marked red with the reason.
 */
export const AppraisalGrid: React.FC<{
  reqs: readonly RequisitionItem[];
  reasons: readonly DemandReasonConfig[];
  /** Groups already in use (all requisitions), offered as names to reuse. */
  groups: readonly string[];
  review: Review;
  canEdit: boolean;
}> = ({ reqs, reasons, groups, review, canEdit }) => {
  const columns = useMemo<GridColumn<RequisitionItem>[]>(
    () => [
      { key: 'req', title: 'REQ', type: 'text', width: 120, readOnly: true, get: (r) => r.code },
      { key: 'code', title: 'Q-Code', type: 'text', width: 100, readOnly: true, get: (r) => r.itemCode ?? '' },
      { key: 'part', title: 'Name', type: 'text', width: 220, readOnly: true, get: (r) => r.customName || r.title },
      { key: 'process', title: 'Process', type: 'text', width: 80, readOnly: true, get: (r) => processKey(r) },
      { key: 'qty', title: 'Qty', type: 'number', width: 60, readOnly: true, get: (r) => r.approvedQuantity ?? r.quantity },
      { key: 'amount', title: 'Amount', type: 'number', width: 90, readOnly: true, get: (r) => Math.round(r.estimatedPrice * (r.approvedQuantity ?? r.quantity) * 100) / 100 },
      // What the requestor entered, shown only: LEC groups the requisition from it.
      { key: 'demand', title: 'Reason', type: 'text', width: 150, readOnly: true, get: (r) => (r.demandType ? `${r.demandType} · ${reasons.find((d) => d.code === r.demandType)?.label ?? ''}` : '') },
      { key: 'wrote', title: 'Requestor wrote', type: 'text', width: 280, readOnly: true, get: (r) => requestorText(r) },
      // No list defined beforehand: LEC names the main reason, reusing a name already in use.
      { key: 'group', title: 'Reason group (LEC)', type: 'text', width: 170, get: (r) => r.reasonGroup ?? '' },
      { key: 'over', title: 'Over', type: 'checkbox', width: 55, get: (r) => Boolean(r.overPurchase) },
      {
        key: 'overReason',
        title: 'Over reason',
        type: 'text',
        width: 180,
        get: (r) => r.overPurchaseReason ?? '',
        validate: (v, d) => (d.over === true && !String(v ?? '').trim() ? 'Give the over purchase reason' : null),
      },
    ],
    [reasons],
  );

  const onSave = async (changes: GridChanges) => saveAppraisal(changes, reqs, review, groups);

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-surface dark:bg-slate-900 p-3">
      <DataGrid
        label="Appraisal preparation"
        columns={columns}
        rows={reqs}
        rowKey={(r) => r.code}
        keyColumn="req"
        canEdit={canEdit}
        fixedRows
        onSave={onSave}
        height={Math.min(560, 60 + reqs.length * 28)}
        hint={
          <>
            Read what the requestor wrote and type the main reason group (the same name puts requisitions together); tick Over and give its reason. Paste a column from
            Excel for many rows. Save applies the review rules to each row.
            {groups.length > 0 && <span className="block mt-0.5">Groups in use: {groups.join(' · ')}</span>}
          </>
        }
      />
    </div>
  );
};
