import { describe, expect, it } from 'vitest';
import type { RequisitionItem } from '../types/requisition';
import { checkUsagePlan, deliveryRisk, deriveStages, effectiveUsagePlan, emsDate, parseEmsPoRequest, progressStatusInfo } from './progress';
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

describe('parseEmsPoRequest', () => {
  const payload = (row: Record<string, string>, params = { ErrorCode: '0' }) => ({
    params,
    datasets: { ds_param: { cols: Object.keys(row), rows: [Object.values(row)] } },
  });

  it('maps EMS columns, dates and flags', () => {
    const [p] = parseEmsPoRequest(
      payload({
        prvNo: 'Q2405-1',
        prvStatus: 'Confirm PO Review',
        prvStatusCode: 'QP007',
        item: 'QX',
        poNo: '854730',
        poDate: '20261101000000000',
        poQty: '4',
        receivingQty: '',
        poCancelFlag: 'N',
        realLeadTime: '14',
      }),
    );
    expect(p).toMatchObject({
      prvNo: 'Q2405-1',
      prvStatusCode: 'QP007',
      poNo: '854730',
      poDate: '2026-11-01',
      poQty: 4,
      receivingQty: undefined,
      poCancelled: false,
      realLeadTimeDays: 14,
    });
  });

  it('throws the EMS message on a negative error code', () => {
    expect(() => parseEmsPoRequest(payload({}, { ErrorCode: '-400', errorMsg: 'bad' } as never))).toThrow('bad');
  });

  it('formats EMS dates and ignores junk', () => {
    expect(emsDate('20261011')).toBe('2026-10-11');
    expect(emsDate('')).toBeUndefined();
  });
});

describe('deriveStages', () => {
  const states = (r: RequisitionItem, ems?: Parameters<typeof deriveStages>[1]) =>
    deriveStages(r, ems, TODAY).map((s) => s.state);

  it('marks the first open step as current', () => {
    expect(states(req())).toEqual(['done', 'current', 'todo', 'todo', 'todo']);
    expect(states(req({ status: 'APPROVED' }))).toEqual(['done', 'done', 'current', 'todo', 'todo']);
  });

  it('uses EMS PO and receiving data, and LEC ETD for shipping', () => {
    const ems = { prvNo: 'P', prvStatus: '', prvStatusCode: '', item: 'QX', poNo: '1', poQty: 4, poCancelled: false };
    expect(states(req({ status: 'APPROVED' }), ems)).toEqual(['done', 'done', 'done', 'current', 'todo']);
    expect(states(req({ status: 'APPROVED', etd: '2026-11-22' }), ems)).toEqual(['done', 'done', 'done', 'done', 'current']);
    expect(states(req({ status: 'APPROVED' }), { ...ems, receivingQty: 4 })).toEqual(['done', 'done', 'done', 'done', 'done']);
  });

  it('shows rejection and PO cancellation as failed', () => {
    expect(states(req({ status: 'REJECTED' }))).toEqual(['done', 'failed', 'todo', 'todo', 'todo']);
    const cancelled = { prvNo: 'P', prvStatus: '', prvStatusCode: '', item: 'QX', poCancelled: true };
    expect(states(req({ status: 'APPROVED' }), cancelled)).toEqual(['done', 'done', 'failed', 'todo', 'todo']);
  });

  it('keeps downstream steps pending until review and PO are completed, and ignores mismatched PRVs', () => {
    const oldPo = { prvNo: 'OLD-1', prvStatus: 'Received', prvStatusCode: 'QP010', item: 'QX', poNo: '99', receivingQty: 10, poCancelled: false };
    // Before review finishes, an unrelated EMS PO for the same Q-Code must not advance PO/Shipped/Received.
    expect(states(req({ status: 'SUBMITTED', etd: '2026-11-20' }), oldPo)).toEqual(['done', 'current', 'todo', 'todo', 'todo']);
    expect(states(req({ status: 'REJECTED' }), oldPo)).toEqual(['done', 'failed', 'todo', 'todo', 'todo']);
    // An approved requisition with ETD in the past but no PO yet must still wait at PO.
    expect(states(req({ status: 'APPROVED', etd: '2026-11-20' }))).toEqual(['done', 'done', 'current', 'todo', 'todo']);
    // A linked PRV that does not match the returned EMS row is ignored.
    expect(states(req({ status: 'APPROVED', emsPrvNo: 'P-LINKED' }), oldPo)).toEqual(['done', 'done', 'current', 'todo', 'todo']);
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
});

describe('permissionsFor', () => {
  it('lets engineers edit rules, engineers and LEC edit groups, LEC edit delivery', () => {
    expect(permissionsFor('REQUESTOR')).toMatchObject({ editRules: true, editSubstituteGroups: true, editDelivery: false });
    expect(permissionsFor('APPROVER')).toMatchObject({ editRules: false, editSubstituteGroups: true, editDelivery: true });
    expect(permissionsFor('AUDITOR')).toMatchObject({ editRules: false, editSubstituteGroups: false, editDelivery: false });
    // docs/plans/permissions-plan.md: ADMIN keeps processes and lines; LEC the organisation; EM Nos LEC + engineers.
    expect(permissionsFor('ADMIN')).toMatchObject({ editLines: true, editMasterData: false, editEmNo: false });
    expect(permissionsFor('APPROVER')).toMatchObject({ editLines: false, editMasterData: true, editEmNo: true });
    expect(permissionsFor('REQUESTOR')).toMatchObject({ editLines: false, editMasterData: false, editEmNo: true });
    expect(Object.values(permissionsFor('VIEWER')).some(Boolean)).toBe(false);
  });
});
