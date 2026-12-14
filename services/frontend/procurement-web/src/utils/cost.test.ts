import { describe, expect, it } from 'vitest';
import { NEXACRO_ITEMS_DB, NexacroItemInfo } from '../data/nexacroItems';
import type { LecReviewerConfig } from '../types/personnel';
import type { RequisitionItem } from '../types/requisition';
import { costOverview } from './cost';
import { applyReview } from './review';

let n = 0;
const req = (o: Partial<RequisitionItem> = {}): RequisitionItem => ({
  id: `r${++n}`, code: `REQ-${n}`, itemCode: 'QA', title: 'Sensor', category: '', quantity: 10, unit: 'EA', estimatedPrice: 20, currency: 'USD',
  status: 'UNDER_REVIEW', priority: 'HIGH', department: 'Team 2', team: 'T2', requestedBy: 'VH900001', createdAt: '2026-11-20T00:00:00Z',
  ...o,
});
const item = (o: Partial<NexacroItemInfo> = {}): NexacroItemInfo => ({ ...NEXACRO_ITEMS_DB['QCAC06726'], item_code: 'QA', unit_price_sp: 20, min_order_qty: 1, unit_price_status_code: 'UP001', ...o });
const reviewer = { id: 'l1', employeeId: 'VH900039', name: 'LEC A', approvalLimitUSD: 150, isActive: true } as LecReviewerConfig;

describe('costOverview', () => {
  it('shows requested, approved and net purchase amounts with the fulfilment saving', () => {
    const c = costOverview(req({ approvedQuantity: 8, costSavingUSD: 60, procurementStrategy: 'WH_TRANSFER' }), { item: item() });
    expect(c.requested).toEqual({ label: 'Requested', quantity: 10, amount: 200 });
    expect(c.current.amount).toBe(160);
    expect(c.reduction).toBe(40);
    expect(c.netPurchase).toBe(100);
    expect(c.noPrice).toBe(false);
  });

  it('tells where the price comes from and how it changed', () => {
    const c = costOverview(req({ estimatedPrice: 25, registeredUnitPrice: 20, costDecision: { outcome: 'APPROVE', by: 'Cost team B', enteredBy: 'LEC A', at: '', unitPrice: 25 } }), {
      item: item({ unit_price_sp: 22 }),
    });
    expect(c).toMatchObject({ unitPrice: 25, priceSource: 'COST_TEAM', priceBy: 'Cost team B', registeredUnitPrice: 20, catalogPrice: 22 });
    expect(costOverview(req({ estimatedPrice: 0 })).noPrice).toBe(true);
    expect(costOverview(req(), { item: item({ unit_price_status_code: 'UP004' }) }).noPrice).toBe(true);
  });

  it('lists quantity steps, MOQ rounding and the approval limit of the assigned reviewer', () => {
    const r = req({ quantity: 12, approvedQuantity: 9, leaderDecision: { outcome: 'APPROVE', by: 'Lead', enteredBy: 'LEC A', at: '', quantity: 9 }, assignedReviewerEmployeeId: 'VH900039' });
    const c = costOverview(r, { item: item({ min_order_qty: 5 }), reviewers: [reviewer] });
    expect(c.steps).toEqual([{ label: 'Leader approved', quantity: 9, amount: 180 }]);
    expect(c.moqRounded).toEqual({ label: 'Rounded to MOQ', quantity: 10, amount: 200 });
    expect(c.limit).toEqual({ reviewer: 'LEC A', amount: 150, exceeded: true });
  });

  it('adds up other open spend for the same code and the same team', () => {
    const me = req();
    const all = [me, req({ quantity: 5 }), req({ itemCode: 'QB', quantity: 1, estimatedPrice: 100 }), req({ status: 'FULFILLED', quantity: 99 }), req({ team: 'OTHER', itemCode: 'QZ' })];
    const c = costOverview(me, { requisitions: all });
    expect(c.sameCode).toEqual({ count: 1, quantity: 5, amount: 100 });
    expect(c.team).toEqual({ count: 2, amount: 200 });
  });
});

describe('registered unit price', () => {
  it('is kept when the cost team agrees another price', () => {
    const r = req({ status: 'UNDER_REVIEW', reviewStage: 'COST', requestorEmployeeId: 'VH900001' });
    const res = applyReview(
      r,
      'COST_DECISION',
      { outcome: 'APPROVE', onBehalfOf: 'Cost team B', unitPrice: 24 },
      { employeeId: 'VH900039', name: 'LEC A', role: 'APPROVER' },
      { now: new Date('2026-11-25T00:00:00Z'), reviewers: [], makeId: () => 'e1' },
    );
    expect(res.ok && res.req).toMatchObject({ estimatedPrice: 24, registeredUnitPrice: 20 });
  });
});
