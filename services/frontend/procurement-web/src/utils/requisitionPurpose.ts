import type { RequisitionItem, RequisitionPurpose, ReviewAction, ReviewEvent } from '../types/requisition';
import type { CartEntry } from '../context/ReplenishmentContext';

/**
 * Quote-only requisitions (docs/plans/quote-only-requisition-plan.md) go through the normal review
 * but are never ordered: every figure of money to spend, demand to buy or PO progress counts
 * purchases only. Ask here instead of comparing `purpose` in each screen.
 */
export const isQuoteOnly = (r: Pick<RequisitionItem, 'purpose'>): boolean => r.purpose === 'QUOTE_ONLY';

/** A requisition that may be ordered (older ones without a purpose are purchases). */
export const isPurchase = (r: Pick<RequisitionItem, 'purpose'>): boolean => !isQuoteOnly(r);

/** The list's Purpose select. */
export type PurposeFilter = 'ALL' | RequisitionPurpose;
export const PURPOSE_FILTERS: readonly PurposeFilter[] = ['ALL', 'PURCHASE', 'QUOTE_ONLY'];
export const matchesPurpose = (r: Pick<RequisitionItem, 'purpose'>, filter: PurposeFilter): boolean =>
  filter === 'ALL' || (filter === 'QUOTE_ONLY' ? isQuoteOnly(r) : isPurchase(r));

/** Why "Close as quoted" is not possible yet; null when it is. */
export type QuoteCloseBlock = 'notQuoteOnly' | 'notApproved' | 'noPrice';

/**
 * The price a quote-only requisition ends with: the received quote, or the registered price when
 * the code needed no quote (it already had one). Undefined while the quote is still open.
 */
export function quotedPriceOf(r: RequisitionItem): number | undefined {
  if (r.quotedUnitPrice !== undefined) return r.quotedUnitPrice;
  if (!r.quote) return r.registeredUnitPrice ?? r.estimatedPrice;
  return r.quote.status === 'RECEIVED' ? r.quote.unitPrice : undefined;
}

const QUOTE_CLOSABLE_STATUSES = new Set(['SUBMITTED', 'UNDER_REVIEW', 'FEEDBACK_PENDING', 'PENDING', 'APPROVED']);

export function quoteCloseBlock(r: RequisitionItem): QuoteCloseBlock | null {
  if (!isQuoteOnly(r)) return 'notQuoteOnly';
  if (!QUOTE_CLOSABLE_STATUSES.has(r.status)) return 'notApproved';
  return quotedPriceOf(r) === undefined ? 'noPrice' : null;
}

/** Who did it and when, for the review event each step below records. */
export interface PurposeStep {
  by: string;
  byEmployeeId: string;
  role: ReviewEvent['role'];
  at: string;
}

const eventOf = (action: ReviewAction, step: PurposeStep, note?: string): ReviewEvent => ({
  id: `rv-${new Date(step.at).getTime()}-${Math.random().toString(36).slice(2, 7)}`,
  action,
  by: step.by,
  byEmployeeId: step.byEmployeeId,
  role: step.role,
  at: step.at,
  note,
});

/** APPROVED → QUOTED with the price; the caller checks `quoteCloseBlock` first. */
export function closeAsQuoted(r: RequisitionItem, step: PurposeStep): RequisitionItem {
  const price = quotedPriceOf(r);
  return {
    ...r,
    status: 'QUOTED',
    quotedAt: step.at,
    quotedUnitPrice: price,
    reviewHistory: [...(r.reviewHistory ?? []), eventOf('CLOSE_QUOTED', step, price === undefined ? undefined : String(price))],
  };
}

/** Records on one requisition of the pair the other one's code, in both directions. */
export function linkedTo(r: RequisitionItem, otherCode: string, step: PurposeStep): RequisitionItem {
  const link = isQuoteOnly(r) ? { purchaseRequisitionId: otherCode } : { fromQuoteRequisitionId: otherCode };
  return { ...r, ...link, reviewHistory: [...(r.reviewHistory ?? []), eventOf('LINK_PURCHASE', step, otherCode)] };
}

/** A purchase-prep line for the purchase made from a quoted requisition: same code, team and usage. */
export function purchaseEntryFrom(r: RequisitionItem): CartEntry {
  return {
    itemCode: r.itemCode ?? r.code,
    quantity: r.approvedQuantity ?? r.quantity,
    team: r.team,
    source: 'MANUAL',
    fields: {
      fromQuoteRequisitionId: r.code,
      demandType: r.demandType,
      purchaseReason: r.purchaseReason,
      referenceNo: r.referenceNo,
      processStep: r.processStep,
      machineLines: r.machineLines,
      machineName: r.machineName,
      ebomUnit: r.ebomUnitCode,
      ebomAssembly: r.ebomAssemblyCode,
      usageStart: r.usageStart,
      usageEnd: r.usageEnd,
      problemDescription: r.problemDescription,
      currentSituation: r.currentSituation,
    },
  };
}

/** Copy a submitted/open requisition back into the Registration cart so the requestor can edit and resubmit it. */
export function cartEntryFromRequisition(r: RequisitionItem): CartEntry {
  return {
    itemCode: r.itemCode ?? r.code,
    quantity: r.quantity,
    team: r.team,
    source: 'MANUAL',
    ruleId: r.ruleId,
    fields: {
      demandType: r.demandType,
      purchaseReason: r.purchaseReason,
      whyNew: r.whyNew,
      whyNewNote: r.whyNewNote,
      referenceNo: r.referenceNo,
      priority: r.priority,
      urgent: r.urgent,
      urgentReason: r.urgentReason,
      processStep: r.processStep,
      machineLines: r.machineLines,
      machineName: r.machineName,
      ebomUnit: r.ebomUnitCode,
      ebomAssembly: r.ebomAssemblyCode,
      usageStart: r.usageStart,
      usageEnd: r.usageEnd,
      problemDescription: r.problemDescription,
      currentSituation: r.currentSituation,
      lineRunningStatus: r.lineRunningStatus,
      bufferQuantityOnLine: r.bufferQuantityOnLine,
      substituteType: r.substituteType,
      substituteCode: r.substituteCode,
      substituteReason: r.substituteReason,
    },
  };
}
