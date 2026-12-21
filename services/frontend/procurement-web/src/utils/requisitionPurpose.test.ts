import { describe, expect, it } from 'vitest';
import type { RequisitionItem } from '../types';
import type { NexacroItemInfo } from '../data/nexacroItems';
import { monthlyOverview, spendByGroup, stockOfOpenCodes, workflowSteps } from './dashboard';
import { DEFAULT_OVERDUE_POLICY, overdueAlerts } from './overdue';
import { deriveStages, progressStatusInfo } from './progress';
import { poLine } from '../test/poLine';
import { isPurchase, isQuoteOnly, quoteCloseBlock } from './requisitionPurpose';
import { stageOf } from './review';

let n = 0;
const req = (o: Partial<RequisitionItem> = {}): RequisitionItem => ({
  id: `r${++n}`, code: `REQ-${n}`, itemCode: 'QA', title: 'Sensor', category: '', quantity: 10, unit: 'EA', estimatedPrice: 20, currency: 'USD',
  status: 'APPROVED', reviewStage: undefined, priority: 'HIGH', department: 'Team 2', requestedBy: 'VH900001', requestorEmployeeId: 'VH900001',
  createdAt: '2026-11-20T00:00:00Z', processStep: 'PD', team: 'T1',
  ...o,
});
const quote = (o: Partial<RequisitionItem> = {}) => req({ purpose: 'QUOTE_ONLY', ...o });
const item = { onhand_qty: 100, available_qty: 100, transfer_qty: 0, po_remained_qty: 0 } as NexacroItemInfo;

describe('requisition purpose', () => {
  it('treats older requisitions without a purpose as purchases', () => {
    expect(isPurchase(req())).toBe(true);
    expect(isQuoteOnly(req())).toBe(false);
    expect(isPurchase(quote())).toBe(false);
  });

  it('never counts an approved quote-only requisition as spend, demand or "to order"', () => {
    const list = [req({ quantity: 1 }), quote({ quantity: 50 })];
    expect(spendByGroup(list, '2026-11').reduce((s, g) => s + g.amount, 0)).toBe(20);
    const [month] = monthlyOverview(list, ['2026-11'], {}, 'ALL');
    expect([month.count, month.registered, month.approved]).toEqual([1, 20, 20]);
    expect(stockOfOpenCodes(list, () => item)[0].demand).toBe(1);
    expect(workflowSteps(list).find((s) => s.id === 'APPROVED')?.count).toBe(1);
  });

  it('does not wait for a PO on a quote-only requisition', () => {
    const now = Date.parse('2027-01-31T00:00:00Z');
    const kinds = overdueAlerts([req(), quote()], DEFAULT_OVERDUE_POLICY, now).map((a) => a.requisitionId);
    expect(kinds).toHaveLength(1);
    expect(deriveStages(quote({ status: 'APPROVED' }), { requisition_id: 'r', line: poLine(), allocated_qty: 0, shared_with: 1, suggestions: [] })[2].state).not.toBe('done');
  });

  it('ends a quote-only requisition as quoted, after waiting for the price', () => {
    const waiting = quote();
    expect(progressStatusInfo(waiting, deriveStages(waiting)).defaultLabel).toBe('Waiting for the price');
    const quoted = quote({ status: 'QUOTED' });
    expect(progressStatusInfo(quoted, deriveStages(quoted))).toMatchObject({ defaultLabel: 'Quoted ✓', tone: 'done' });
    expect(stageOf(quoted)).toBe('DONE');
  });

  it('allows closing a submitted quote-only requisition as quoted once a price is known (Option B)', () => {
    expect(quoteCloseBlock(quote({ status: 'SUBMITTED', estimatedPrice: 20 }))).toBeNull();
    expect(quoteCloseBlock(quote({ status: 'SUBMITTED', quote: { status: 'NEEDED' } }))).toBe('noPrice');
    expect(quoteCloseBlock(quote({ status: 'DRAFT' }))).toBe('notApproved');
    expect(quoteCloseBlock(req({ status: 'SUBMITTED' }))).toBe('notQuoteOnly');
  });
});
