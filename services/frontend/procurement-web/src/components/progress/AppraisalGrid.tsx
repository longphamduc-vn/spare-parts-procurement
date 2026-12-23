import React, { useMemo } from 'react';
import { useLanguage } from '../../context/LanguageContext';
import type { Translate } from '../../i18n/translate';
import { DataGrid } from '../grid/DataGrid';
import type { GridChanges, GridColumn, GridSaveError } from '../grid/types';
import type { DemandReasonConfig, RequisitionItem, ReviewAction } from '../../types/requisition';
import type { ReviewPayload } from '../../utils/review';
import { processKey } from '../../utils/sgTarget';
import { normalizeGroup, requestorText } from '../../utils/reasonGroups';

type Review = (id: string, action: ReviewAction, payload: ReviewPayload) => string | null;

/** Applies the grid changes through the review rules; returns the refused rows and why. */
export function saveAppraisal(
  { upserts, deletes }: GridChanges,
  reqs: readonly RequisitionItem[],
  review: Review,
  groups: readonly string[],
  t: Translate,
): GridSaveError[] {
  const known = [...groups];
  const errors: GridSaveError[] = deletes.map((key) => ({ key, field: null, message: t('progressDetail.appraisal.noDelete') }));
  for (const { draft, key, isNew } of upserts) {
    const req = reqs.find((r) => r.code === key);
    if (isNew || !req) {
      errors.push({ key, field: null, message: t('progressDetail.appraisal.onlyListed') });
      continue;
    }
    // A typed name joins a group in use with the same name (other case or spaces); empty clears it.
    const rawGroup = String(draft.group ?? '').trim();
    const group = rawGroup ? normalizeGroup(rawGroup, known) : '';
    if (group && !known.includes(group)) known.push(group);
    if (group !== (req.reasonGroup ?? '')) {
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
export type AppraisalDraftPatch = { reasonGroup?: string; overPurchase?: boolean; overPurchaseReason?: string };

export const AppraisalGrid: React.FC<{
  reqs: readonly RequisitionItem[];
  reasons: readonly DemandReasonConfig[];
  /** Groups already in use (all requisitions), offered as names to reuse. */
  groups: readonly string[];
  review: Review;
  canEdit: boolean;
  onDraftChange?: (patches: Record<string, AppraisalDraftPatch>) => void;
  onOpen?: (req: RequisitionItem) => void;
}> = ({ reqs, reasons, groups, review, canEdit, onDraftChange, onOpen }) => {
  const { t } = useLanguage();
  const columns = useMemo<GridColumn<RequisitionItem>[]>(
    () => [
      { key: 'req', title: t('reviewList.grid.req'), type: 'text', width: 120, readOnly: true, get: (r) => r.code },
      { key: 'code', title: t('reviewList.grid.code'), type: 'text', width: 100, readOnly: true, get: (r) => r.itemCode ?? '' },
      { key: 'part', title: t('reviewList.grid.name'), type: 'text', width: 240, readOnly: true, get: (r) => r.customName || r.title },
      { key: 'process', title: t('reviewList.grid.process'), type: 'text', width: 75, readOnly: true, get: (r) => processKey(r) },
      { key: 'qty', title: t('reviewList.grid.qty'), type: 'number', width: 60, readOnly: true, get: (r) => r.approvedQuantity ?? r.quantity },
      { key: 'amount', title: t('reviewList.grid.amount'), type: 'number', width: 90, readOnly: true, get: (r) => Math.round(r.estimatedPrice * (r.approvedQuantity ?? r.quantity) * 100) / 100 },
      // What the requestor entered, shown only: LEC groups the requisition from it.
      { key: 'demand', title: t('reviewList.grid.reason'), type: 'text', width: 150, readOnly: true, get: (r) => (r.demandType ? `${r.demandType} · ${reasons.find((d) => d.code === r.demandType)?.label ?? ''}` : '') },
      { key: 'wrote', title: t('reviewList.grid.wrote'), type: 'text', width: 360, readOnly: true, get: (r) => requestorText(r) },
      // Editable columns (marked with ✎): LEC names the main reason, reusing a name already in use.
      { key: 'group', title: `✎ ${t('reviewList.grid.group')}`, type: 'text', width: 170, get: (r) => r.reasonGroup ?? '' },
      { key: 'over', title: `✎ ${t('reviewList.grid.over')}`, type: 'checkbox', width: 70, get: (r) => Boolean(r.overPurchase) },
      {
        key: 'overReason',
        title: `✎ ${t('reviewList.grid.overReason')}`,
        type: 'text',
        width: 190,
        get: (r) => (r.overPurchase ? (r.overPurchaseReason ?? '') : ''),
        validate: (v, d) => (d.over === true && !String(v ?? '').trim() ? t('reviewList.grid.overReasonRequired') : null),
      },
    ],
    [reasons, t],
  );

  const onSave = async (changes: GridChanges) => saveAppraisal(changes, reqs, review, groups, t);
  const handleDraft = (changes: GridChanges) => {
    if (!onDraftChange) return;
    const known = [...groups];
    const patches: Record<string, AppraisalDraftPatch> = {};
    for (const { key, draft, isNew } of changes.upserts) {
      if (isNew) continue;
      const rawGroup = String(draft.group ?? '').trim();
      const reasonGroup = rawGroup ? normalizeGroup(rawGroup, known) : '';
      if (reasonGroup && !known.includes(reasonGroup)) known.push(reasonGroup);
      patches[key] = {
        reasonGroup,
        overPurchase: draft.over === true,
        overPurchaseReason: draft.over === true ? String(draft.overReason ?? '').trim() : '',
      };
    }
    onDraftChange(patches);
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-surface dark:bg-slate-900 p-3 shadow-sm">
      <DataGrid
        label={t('reviewList.grid.label')}
        columns={columns}
        rows={reqs}
        rowKey={(r) => r.code}
        keyColumn="req"
        canEdit={canEdit}
        fixedRows
        onSave={onSave}
        onDraftChange={handleDraft}
        onRowOpen={onOpen ? (code) => { const found = reqs.find((r) => r.code === code); if (found) onOpen(found); } : undefined}
        height={Math.min(560, Math.max(220, 120 + reqs.length * 32))}
        hint={
          <>
            {t('reviewList.grid.hint')}
            {groups.length > 0 && <span className="block mt-0.5">{t('reviewList.grid.groupsInUse', { groups: groups.join(' · ') })}</span>}
          </>
        }
      />
    </div>
  );
};
