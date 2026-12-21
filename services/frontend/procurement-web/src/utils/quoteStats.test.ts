import { describe, expect, it } from 'vitest';
import type { RequisitionItem } from '../types';
import { computeQuoteStats } from './quoteStats';

const mk = (o: Partial<RequisitionItem> = {}): RequisitionItem => ({
  id: 'r1',
  code: 'REQ-1',
  itemCode: 'QA',
  title: 'Sensor',
  category: '',
  quantity: 2,
  unit: 'EA',
  estimatedPrice: 10,
  currency: 'USD',
  status: 'SUBMITTED',
  priority: 'MEDIUM',
  department: 'T1',
  requestedBy: 'alice',
  requestorEmployeeId: 'E1',
  createdAt: '2026-12-01T00:00:00Z',
  ...o,
});

describe('computeQuoteStats', () => {
  it('returns empty stats when there are no quote-only requisitions', () => {
    const s = computeQuoteStats([mk({ purpose: 'PURCHASE' })], '2026-12');
    expect(s).toEqual({
      total: 0,
      openQuotes: 0,
      quotedThisMonth: 0,
      quotedTotal: 0,
      convertedCount: 0,
      convertedRatePct: null,
      avgTimeToQuoteDays: null,
    });
  });

  it('computes open, quoted this month, avg days and conversion rate', () => {
    const list = [
      mk({ id: '1', purpose: 'QUOTE_ONLY', status: 'SUBMITTED' }),
      mk({
        id: '2',
        purpose: 'QUOTE_ONLY',
        status: 'QUOTED',
        createdAt: '2026-12-01T00:00:00Z',
        quotedAt: '2026-12-04T00:00:00Z',
        purchaseRequisitionId: 'REQ-99',
      }),
      mk({
        id: '3',
        purpose: 'QUOTE_ONLY',
        status: 'QUOTED',
        createdAt: '2026-11-10T00:00:00Z',
        quotedAt: '2026-11-15T00:00:00Z',
      }),
      mk({ id: '4', purpose: 'QUOTE_ONLY', status: 'REJECTED' }),
      mk({ id: '5', purpose: 'PURCHASE', status: 'SUBMITTED' }),
    ];
    expect(computeQuoteStats(list, '2026-12')).toEqual({
      total: 4,
      openQuotes: 1,
      quotedThisMonth: 1,
      quotedTotal: 2,
      convertedCount: 1,
      convertedRatePct: 50,
      avgTimeToQuoteDays: 4,
    });
  });
});
