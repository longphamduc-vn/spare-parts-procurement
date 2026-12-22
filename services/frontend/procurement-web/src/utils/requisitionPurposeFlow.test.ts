import { describe, expect, it } from 'vitest';
import type { RequisitionItem } from '../types';
import { closeAsQuoted, linkedTo, matchesPurpose, purchaseEntryFrom, quoteCloseBlock, quoteOnlyFields, quotedPriceOf, type PurposeStep } from './requisitionPurpose';

const req = (o: Partial<RequisitionItem> = {}): RequisitionItem => ({
  id: 'r1', code: 'REQ-2026-001', itemCode: 'QA', title: 'Sensor', category: '', quantity: 10, unit: 'EA', estimatedPrice: 20, currency: 'USD',
  status: 'APPROVED', priority: 'HIGH', department: 'Team 2', requestedBy: 'VH900001', requestorEmployeeId: 'VH900001',
  createdAt: '2026-11-20T00:00:00Z', processStep: 'PD', team: 'T1', purpose: 'QUOTE_ONLY',
  ...o,
});
const step: PurposeStep = { by: 'LEC One', byEmployeeId: 'VH900002', role: 'REVIEWER', at: '2026-12-01T08:00:00.000Z' };

describe('close as quoted', () => {
  it('waits for the received price, then records it', () => {
    const open = req({ quote: { status: 'REQUESTED' } });
    expect(quotedPriceOf(open)).toBeUndefined();
    expect(quoteCloseBlock(open)).toBe('noPrice');

    const priced = req({ quote: { status: 'RECEIVED', unitPrice: 12.5 } });
    expect(quoteCloseBlock(priced)).toBeNull();
    const closed = closeAsQuoted(priced, step);
    expect(closed).toMatchObject({ status: 'QUOTED', quotedAt: step.at, quotedUnitPrice: 12.5 });
    expect(closed.reviewHistory?.slice(-1)[0]).toMatchObject({ action: 'CLOSE_QUOTED', byEmployeeId: 'VH900002' });
  });

  it('takes the registered price when the code needed no quote', () => {
    expect(quotedPriceOf(req({ registeredUnitPrice: 18 }))).toBe(18);
    expect(quoteCloseBlock(req())).toBeNull();
  });

  it('is only for open quote-only requisitions (submitted up to approved: Option B)', () => {
    expect(quoteCloseBlock(req({ purpose: 'PURCHASE' }))).toBe('notQuoteOnly');
    expect(quoteCloseBlock(req({ status: 'DRAFT' }))).toBe('notApproved');
    expect(quoteCloseBlock(req({ status: 'UNDER_REVIEW', registeredUnitPrice: 18 }))).toBeNull();
  });
});

describe('turn a quote into a purchase', () => {
  it('prefills the purchase-prep line from the quoted requisition', () => {
    const quoted = req({ status: 'QUOTED', ebomEmNo: 'EM-1', usageStart: '2027-01-01', machineLines: ['#201'], demandType: 'PM' });
    expect(purchaseEntryFrom(quoted)).toMatchObject({
      itemCode: 'QA',
      quantity: 10,
      team: 'T1',
      fields: { fromQuoteRequisitionId: 'REQ-2026-001', usageStart: '2027-01-01', machineLines: ['#201'], demandType: 'PM', processStep: 'PD' },
    });
  });

  it('makes a purchase line priced at the quote', () => {
    expect(purchaseEntryFrom(req({ status: 'QUOTED', quotedUnitPrice: 12 })).fields).toMatchObject({ purpose: 'PURCHASE', quotedUnitPrice: 12 });
  });

  it('puts only the quote fields on a quote requisition', () => {
    const fields = quoteOnlyFields({ quotePurpose: 'COMPARE', quoteDueDate: '2027-01-05' });
    expect(fields).toMatchObject({ purpose: 'QUOTE_ONLY', quotePurpose: 'COMPARE', quoteDueDate: '2027-01-05' });
    for (const key of ['demandType', 'purchaseReason', 'usageStart', 'usageEnd', 'urgent', 'substituteCode'] as const) {
      expect(key in fields && fields[key] === undefined, key).toBe(true);
    }
  });

  it('links both requisitions with an event on each', () => {
    const quoted = linkedTo(req({ status: 'QUOTED' }), 'REQ-2026-009', step);
    const purchase = linkedTo(req({ code: 'REQ-2026-009', purpose: 'PURCHASE', status: 'SUBMITTED' }), 'REQ-2026-001', step);
    expect(quoted.purchaseRequisitionId).toBe('REQ-2026-009');
    expect(purchase.fromQuoteRequisitionId).toBe('REQ-2026-001');
    expect(quoted.reviewHistory?.slice(-1)[0]?.action).toBe('LINK_PURCHASE');
    expect(purchase.reviewHistory?.slice(-1)[0]?.note).toBe('REQ-2026-001');
  });
});

describe('purpose filter', () => {
  it('reads a requisition without a purpose as a purchase', () => {
    expect(matchesPurpose({}, 'PURCHASE')).toBe(true);
    expect(matchesPurpose({}, 'QUOTE_ONLY')).toBe(false);
    expect(matchesPurpose({ purpose: 'QUOTE_ONLY' }, 'QUOTE_ONLY')).toBe(true);
    expect(matchesPurpose({ purpose: 'QUOTE_ONLY' }, 'ALL')).toBe(true);
  });
});
