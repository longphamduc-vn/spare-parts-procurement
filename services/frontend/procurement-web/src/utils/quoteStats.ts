import type { RequisitionItem } from '../types/requisition';
import { isQuoteOnly } from './requisitionPurpose';

export interface QuoteStats {
  total: number;
  openQuotes: number;
  quotedThisMonth: number;
  quotedTotal: number;
  convertedCount: number;
  /** Percentage 0–100, or null when no quote has closed yet. */
  convertedRatePct: number | null;
  /** Average days from createdAt to quotedAt, or null when unavailable. */
  avgTimeToQuoteDays: number | null;
}

const CLOSED_STATUSES = new Set(['QUOTED', 'REJECTED', 'WITHDRAWN']);

/** Aggregate statistics for quote-only requisitions; never counts toward spend or POs. */
export function computeQuoteStats(requisitions: readonly RequisitionItem[], month: string): QuoteStats {
  const quotes = requisitions.filter(isQuoteOnly);
  let openQuotes = 0;
  let quotedThisMonth = 0;
  let quotedTotal = 0;
  let convertedCount = 0;
  let durationSumDays = 0;
  let durationCount = 0;

  for (const r of quotes) {
    if (!CLOSED_STATUSES.has(r.status)) openQuotes += 1;
    if (r.status === 'QUOTED') {
      quotedTotal += 1;
      if (r.quotedAt?.slice(0, 7) === month) quotedThisMonth += 1;
      if (r.purchaseRequisitionId) convertedCount += 1;
      if (r.createdAt && r.quotedAt) {
        const start = Date.parse(r.createdAt);
        const end = Date.parse(r.quotedAt);
        if (!Number.isNaN(start) && !Number.isNaN(end) && end >= start) {
          durationSumDays += (end - start) / 86_400_000;
          durationCount += 1;
        }
      }
    }
  }

  return {
    total: quotes.length,
    openQuotes,
    quotedThisMonth,
    quotedTotal,
    convertedCount,
    convertedRatePct: quotedTotal > 0 ? Math.round((convertedCount * 100) / quotedTotal) : null,
    avgTimeToQuoteDays: durationCount > 0 ? Math.round((durationSumDays / durationCount) * 10) / 10 : null,
  };
}
