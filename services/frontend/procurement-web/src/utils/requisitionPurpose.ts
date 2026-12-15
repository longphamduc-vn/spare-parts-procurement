import type { RequisitionItem } from '../types/requisition';

/**
 * Quote-only requisitions (docs/plans/quote-only-requisition-plan.md) go through the normal review
 * but are never ordered: every figure of money to spend, demand to buy or PO progress counts
 * purchases only. Ask here instead of comparing `purpose` in each screen.
 */
export const isQuoteOnly = (r: Pick<RequisitionItem, 'purpose'>): boolean => r.purpose === 'QUOTE_ONLY';

/** A requisition that may be ordered (older ones without a purpose are purchases). */
export const isPurchase = (r: Pick<RequisitionItem, 'purpose'>): boolean => !isQuoteOnly(r);
