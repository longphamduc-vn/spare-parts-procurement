import type { Priority } from '../types/requisition';
import type { PrepLineFields, PrepSource } from '../types/replenishment';
import type { LineIssue } from './purchasePrep';

/**
 * Why a spare part is bought (docs/analysis/spare-part-purchase-reasons.xlsx). It sits beside the
 * demand type (MP, Safety stock, Setup, Dev, PM), which is only what is entered for the purchase:
 * the reason decides what the requestor must justify. A justification says why the part must be
 * bought, not what was already tried.
 */
export type PurchaseReasonGroup =
  | 'INCIDENT'
  | 'PLANNED'
  | 'STOCK'
  | 'PRODUCTION'
  | 'INVESTMENT'
  | 'QUALITY_SAFETY'
  | 'OTHER';

/** Parts of the justification a reason requires; a missing one warns. */
export type JustificationNeed = 'reference' | 'qtyBasis' | 'lineStopped' | 'whyNew';

export interface PurchaseReason {
  code: string;
  group: PurchaseReasonGroup;
  /** Priority the line takes when the reason is chosen. */
  priority: Priority;
  needs: readonly JustificationNeed[];
}

export const PURCHASE_REASON_GROUPS: readonly PurchaseReasonGroup[] = [
  'INCIDENT', 'PLANNED', 'STOCK', 'PRODUCTION', 'INVESTMENT', 'QUALITY_SAFETY', 'OTHER',
];

const reason = (code: string, group: PurchaseReasonGroup, priority: Priority, needs: JustificationNeed[]): PurchaseReason =>
  ({ code, group, priority, needs });

export const PURCHASE_REASONS: readonly PurchaseReason[] = [
  reason('BREAKDOWN', 'INCIDENT', 'URGENT', ['reference', 'lineStopped', 'whyNew']),
  reason('DEGRADED', 'INCIDENT', 'HIGH', ['whyNew']),
  reason('ACCIDENT', 'INCIDENT', 'HIGH', ['reference', 'whyNew']),
  reason('DEFECTIVE', 'INCIDENT', 'HIGH', ['reference', 'whyNew']),
  reason('PM_TIME', 'PLANNED', 'MEDIUM', ['reference', 'qtyBasis']),
  reason('PM_USAGE', 'PLANNED', 'MEDIUM', ['qtyBasis']),
  reason('CONDITION', 'PLANNED', 'HIGH', ['whyNew']),
  reason('OVERHAUL', 'PLANNED', 'MEDIUM', ['reference', 'qtyBasis']),
  reason('CONSUMABLE', 'PLANNED', 'LOW', ['qtyBasis']),
  reason('CALIBRATION', 'PLANNED', 'MEDIUM', ['reference', 'whyNew']),
  reason('MIN_STOCK', 'STOCK', 'MEDIUM', ['qtyBasis']),
  reason('PERIODIC', 'STOCK', 'MEDIUM', ['qtyBasis']),
  reason('CRITICAL_SPARE', 'STOCK', 'HIGH', ['qtyBasis', 'whyNew']),
  reason('LAST_TIME_BUY', 'STOCK', 'HIGH', ['reference', 'qtyBasis']),
  reason('FORWARD_BUY', 'STOCK', 'MEDIUM', ['reference', 'qtyBasis']),
  reason('MODEL_CHANGE', 'PRODUCTION', 'HIGH', ['reference', 'qtyBasis', 'whyNew']),
  reason('SETUP', 'PRODUCTION', 'HIGH', ['reference', 'whyNew']),
  reason('VOLUME', 'PRODUCTION', 'HIGH', ['qtyBasis']),
  reason('RELAYOUT', 'PRODUCTION', 'MEDIUM', ['reference', 'whyNew']),
  reason('INITIAL_SPARES', 'INVESTMENT', 'MEDIUM', ['reference', 'qtyBasis']),
  reason('KAIZEN', 'INVESTMENT', 'MEDIUM', ['reference']),
  reason('RETROFIT', 'INVESTMENT', 'MEDIUM', ['reference']),
  reason('QUALITY', 'QUALITY_SAFETY', 'HIGH', ['reference']),
  reason('SAFETY', 'QUALITY_SAFETY', 'HIGH', ['reference']),
  reason('COMPLIANCE', 'QUALITY_SAFETY', 'HIGH', ['reference']),
  reason('LOAN_RETURN', 'OTHER', 'MEDIUM', ['reference']),
  reason('REPAIR', 'OTHER', 'MEDIUM', []),
  reason('SAMPLE', 'OTHER', 'LOW', ['reference']),
  reason('QUOTE', 'OTHER', 'LOW', []),
];

const BY_CODE = new Map(PURCHASE_REASONS.map((r) => [r.code, r]));

export function purchaseReasonOf(code: string | undefined): PurchaseReason | undefined {
  return code ? BY_CODE.get(code) : undefined;
}

/** Why the part is bought new instead of taken from somewhere else. */
export const WHY_NEW_OPTIONS = ['NO_STOCK', 'NO_WH2', 'NO_SUBSTITUTE', 'NO_LOAN', 'NO_REPAIR'] as const;
export type WhyNewOption = (typeof WHY_NEW_OPTIONS)[number];

/**
 * Justification checks: a missing or unknown reason blocks the line; a missing part the reason
 * needs (reference, quantity basis, line stopped, why new) only warns.
 */
export function justificationIssues(line: PrepLineFields): LineIssue[] {
  if (!line.purchaseReason) {
    return [{ level: 'BLOCK', field: 'purchaseReason', message: 'Purchase reason is required', key: 'purchaseReason.issue.required' }];
  }
  const reason = purchaseReasonOf(line.purchaseReason);
  if (!reason) {
    return [{
      level: 'BLOCK', field: 'purchaseReason', message: `Purchase reason ${line.purchaseReason} does not exist`,
      key: 'purchaseReason.issue.unknown', vars: { reason: line.purchaseReason },
    }];
  }
  const missing: Record<JustificationNeed, boolean> = {
    reference: !line.referenceNo?.trim(),
    qtyBasis: !line.quantityFormula?.trim(),
    lineStopped: line.lineRunningStatus !== 'STALLED',
    whyNew: !line.whyNew?.length && !line.whyNewNote?.trim(),
  };
  return reason.needs.filter((n) => missing[n]).map((n) => ({ ...NEED_ISSUE[n] }));
}

const NEED_ISSUE: Record<JustificationNeed, LineIssue> = {
  reference: { level: 'WARN', field: 'reference', message: 'This reason needs a reference (ticket, plan, 8D, project…)', key: 'purchaseReason.issue.reference' },
  qtyBasis: { level: 'WARN', field: 'quantity', message: 'This reason needs the quantity basis: write the formula', key: 'purchaseReason.issue.qtyBasis' },
  lineStopped: { level: 'WARN', field: 'currentSituation', message: 'Breakdown: the line status should be "stopped"', key: 'purchaseReason.issue.lineStopped' },
  whyNew: { level: 'WARN', field: 'whyNew', message: 'Say why the part is bought new (stock, WH2, substitute, loan, repair)', key: 'purchaseReason.issue.whyNew' },
};

/** The justification of a requisition as display texts ('' when not given). */
export function justificationTexts(
  r: Pick<PrepLineFields, 'purchaseReason' | 'whyNew' | 'whyNewNote' | 'referenceNo'>,
  t: (key: string) => string,
): { reason: string; whyNew: string; reference: string } {
  const reason = purchaseReasonOf(r.purchaseReason);
  const whyNew = [...(r.whyNew ?? []).map((c) => t(`purchaseReason.whyNew.${c}`)), r.whyNewNote?.trim() ?? ''].filter(Boolean);
  return {
    reason: reason ? t(`purchaseReason.reasons.${reason.code}.label`) : r.purchaseReason ?? '',
    whyNew: whyNew.join(', '),
    reference: r.referenceNo ?? '',
  };
}

/** Reason a line created by a replenishment trigger starts with. */
export const REASON_FOR_SOURCE: Partial<Record<PrepSource, string>> = {
  MIN_STOCK: 'MIN_STOCK',
  PERIODIC: 'PERIODIC',
};
