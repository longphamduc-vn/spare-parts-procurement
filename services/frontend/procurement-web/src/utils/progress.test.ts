import { describe, expect, it } from 'vitest';
import type { RequisitionItem } from '../types/requisition';
import type { RequisitionPo } from '../services/emsPoApi';
import { poLine } from '../test/poLine';
import { checkUsagePlan, deliveryRisk, deriveStages, effectiveUsagePlan, leadTimeDates, progressStatusInfo, withLeadTimeDates } from './progress';
import { permissionsFor } from './permissions';

const TODAY = new Date('2026-11-23T00:00:00Z');

const req = (o: Partial<RequisitionItem> = {}): RequisitionItem => ({
  id: 'r1',
  code: 'REQ-2026-001',
  itemCode: 'QX',
  title: 't',
  category: 'c',
  quantity: 4,
  unit: 'EA',
  estimatedPrice: 1,
  currency: 'USD',
  status: 'SUBMITTED',
  priority: 'MEDIUM',
  department: 'd',
  requestedBy: 'x',
  createdAt: '2026-11-20T08:00:00Z',
  ...o,
});

describe('deriveStages', () => {
  const states = (r: RequisitionItem, ems?: Parameters<typeof deriveStages>[1]) =>
    deriveStages(r, ems, TODAY).map((s) => s.state);

  it('marks the first open step as current', () => {
    expect(states(req())).toEqual(['done', 'current', 'todo', 'todo', 'todo']);
    expect(states(req({ status: 'APPROVED' }))).toEqual(['done', 'done', 'current', 'todo', 'todo']);
  });

  const po = (over: Partial<RequisitionPo> = {}, line = poLine()): RequisitionPo =>
    ({ requisition_id: 'r1', line, allocated_qty: 0, shared_with: 1, suggestions: [], ...over });

  it('uses the PO line, its share of the receipt, and LEC ETD for shipping', () => {
    expect(states(req({ status: 'APPROVED' }), po())).toEqual(['done', 'done', 'done', 'current', 'todo']);
    expect(states(req({ status: 'APPROVED', etd: '2026-11-22' }), po())).toEqual(['done', 'done', 'done', 'done', 'current']);
    // Received only once the requisition's own share covers its quantity (4).
    expect(states(req({ status: 'APPROVED' }), po({ allocated_qty: 3 }))).toEqual(['done', 'done', 'done', 'current', 'todo']);
    const done = deriveStages(req({ status: 'APPROVED' }), po({ allocated_qty: 4 }, poLine({ receiving_date: '2026-11-21' })), TODAY);
    expect(done.map((s) => s.state)).toEqual(['done', 'done', 'done', 'done', 'done']);
    expect([done[2].detail, done[4].date, done[4].detail]).toEqual(['PO-1', '2026-11-21', '4 received']);
  });

  it('shows rejection and PO cancellation as failed', () => {
    expect(states(req({ status: 'REJECTED' }))).toEqual(['done', 'failed', 'todo', 'todo', 'todo']);
    const cancelled = po({}, poLine({ po_cancel: true }));
    expect(states(req({ status: 'APPROVED' }), cancelled)).toEqual(['done', 'done', 'failed', 'todo', 'todo']);
  });

  it('keeps downstream steps pending until review and PO are completed', () => {
    const received = po({ allocated_qty: 10 }, poLine({ receiving_qty: 10 }));
    // Before review finishes, a linked PO must not advance PO/Shipped/Received.
    expect(states(req({ status: 'SUBMITTED', etd: '2026-11-20' }), received)).toEqual(['done', 'current', 'todo', 'todo', 'todo']);
    expect(states(req({ status: 'REJECTED' }), received)).toEqual(['done', 'failed', 'todo', 'todo', 'todo']);
    // An approved requisition with ETD in the past but no PO yet must still wait at PO.
    expect(states(req({ status: 'APPROVED', etd: '2026-11-20' }))).toEqual(['done', 'done', 'current', 'todo', 'todo']);
    // Suggestions are not a link.
    expect(states(req({ status: 'APPROVED' }), po({ line: null, suggestions: [poLine()] }))).toEqual(['done', 'done', 'current', 'todo', 'todo']);
  });

  it('distinguishes waiting steps from completed steps in progressStatusInfo', () => {
    const approved = req({ status: 'APPROVED' });
    expect(progressStatusInfo(approved, deriveStages(approved, undefined, TODAY)).defaultLabel).toBe('Waiting for PO');
    const ordered = req({ status: 'ORDERED', etd: '2026-11-30' });
    expect(progressStatusInfo(ordered, deriveStages(ordered, undefined, TODAY)).defaultLabel).toBe('Waiting for dispatch');
    const shipped = req({ status: 'ORDERED', etd: '2026-11-20' });
    expect(progressStatusInfo(shipped, deriveStages(shipped, undefined, TODAY)).defaultLabel).toBe('Awaiting receipt');
    const fulfilled = req({ status: 'FULFILLED' });
    expect(progressStatusInfo(fulfilled, deriveStages(fulfilled, undefined, TODAY)).defaultLabel).toBe('Received ✓');
  });
});

describe('usage plan and delivery risk', () => {
  it('prefers the LEC re-schedule but keeps the engineer plan', () => {
    const r = req({ usageStart: '2026-12-01', usageEnd: '2026-12-10', replannedUsageStart: '2026-12-05' });
    expect(effectiveUsagePlan(r)).toEqual({ start: '2026-12-05', end: '2026-12-10', replanned: true });
    expect(effectiveUsagePlan(req({ usageStart: 'a', usageEnd: 'b' }))).toEqual({ start: 'a', end: 'b', replanned: false });
  });

  it('flags ETA after the usage start as late and close to it as tight', () => {
    expect(deliveryRisk(req({ usageStart: '2026-12-01', eta: '2026-12-03' }))).toBe('LATE');
    expect(deliveryRisk(req({ usageStart: '2026-12-01', eta: '2026-11-30' }))).toBe('TIGHT');
    expect(deliveryRisk(req({ usageStart: '2026-12-01', eta: '2026-11-20' }))).toBe('OK');
    expect(deliveryRisk(req({ usageStart: '2026-12-01' }))).toBe('UNKNOWN');
  });

  it('requires both dates, ordered, and warns inside the lead time', () => {
    expect(checkUsagePlan(undefined, '2026-12-01', 5, TODAY)[0].level).toBe('BLOCK');
    expect(checkUsagePlan('2026-12-05', '2026-12-01', undefined, TODAY)[0].message).toMatch(/before usage start/);
    expect(checkUsagePlan('2026-11-25', '2026-11-30', 14, TODAY)).toMatchObject([
      { level: 'WARN', message: 'Lead time 14d: earliest arrival 2026-12-07' },
    ]);
    expect(checkUsagePlan('2026-12-20', '2026-12-30', 14, TODAY)).toEqual([]);
  });

  it('starts a line needed at the earliest arrival and used for one month after it', () => {
    expect(leadTimeDates(14, TODAY)).toEqual({ neededBy: '2026-12-07', usageStart: '2026-12-07', usageEnd: '2027-01-07' });
    expect(leadTimeDates(undefined, TODAY)).toEqual({});
  });

  it('fills only lines with no date and a known lead time', () => {
    const lines: { itemCode: string; neededBy?: string; usageEnd?: string }[] = [{ itemCode: 'A' }, { itemCode: 'A', usageEnd: '2027-02-01' }, { itemCode: 'B' }];
    const filled = withLeadTimeDates(lines, (c) => (c === 'A' ? 14 : undefined), TODAY);
    expect(filled.map((l) => l.neededBy)).toEqual(['2026-12-07', undefined, undefined]);
    expect(withLeadTimeDates(lines, () => undefined, TODAY)).toBe(lines);
  });
});

describe('permissionsFor', () => {
  it('lets engineers edit rules, engineers and LEC edit groups, LEC edit delivery', () => {
    expect(permissionsFor('REQUESTOR')).toMatchObject({ editRules: true, editSubstituteGroups: true, editDelivery: false });
    expect(permissionsFor('LEC')).toMatchObject({ editRules: false, editSubstituteGroups: true, editDelivery: true });
    expect(permissionsFor('VIEWER', undefined, true)).toMatchObject({ editRules: false, editSubstituteGroups: false, editDelivery: false });
    // docs/plans/permissions-plan.md: ADMIN keeps processes and lines; LEC the organisation; EM Nos LEC + engineers.
    expect(permissionsFor('ADMIN')).toMatchObject({ editLines: true, editMasterData: false, editEmNo: false });
    expect(permissionsFor('LEC')).toMatchObject({ editLines: false, editMasterData: true, editEmNo: true });
    expect(permissionsFor('REQUESTOR')).toMatchObject({ editLines: false, editMasterData: false, editEmNo: true });
    expect(Object.values(permissionsFor('VIEWER')).some(Boolean)).toBe(false);
  });
});
