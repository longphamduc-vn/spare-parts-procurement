import { describe, expect, it } from 'vitest';
import type { RequisitionItem } from '../types';
import type { NexacroItemInfo } from '../data/nexacroItems';
import {
  applyFilter,
  lastMonths,
  latestMonthWithData,
  monthlyOverview,
  myWork,
  purchaseVsIssueBy,
  purchaseVsIssueByMonth,
  sgTeamsInPeriod,
  spendByGroup,
  splitTargetSegments,
  stockOfOpenCodes,
  totalOfMonths,
  workflowSteps,
} from './dashboard';

let n = 0;
const req = (o: Partial<RequisitionItem> = {}): RequisitionItem => ({
  id: `r${++n}`, code: `REQ-${n}`, itemCode: 'QA', title: 'Sensor', category: '', quantity: 10, unit: 'EA', estimatedPrice: 20, currency: 'USD',
  status: 'UNDER_REVIEW', reviewStage: 'LEC', priority: 'HIGH', department: 'Team 2', requestedBy: 'VH900001', requestorEmployeeId: 'VH900001',
  createdAt: '2026-11-20T00:00:00Z', processStep: 'PD', team: 'T1',
  ...o,
});

describe('dashboard', () => {
  it('counts the requisitions and their amount at each of the 7 steps', () => {
    const list = [
      req(),
      req({ status: 'SUBMITTED', reviewStage: undefined }),
      req({ reviewStage: 'LEADER', quantity: 2 }),
      req({ status: 'FEEDBACK_PENDING', reviewStage: 'REQUESTOR_CONFIRM' }),
      req({ reviewStage: 'LEC_CONFIRM' }),
      req({ status: 'APPROVED' }),
      req({ status: 'ORDERED' }),
      req({ status: 'FULFILLED' }),
    ];
    const steps = workflowSteps(list);
    expect(steps.map((s) => s.count)).toEqual([2, 1, 1, 1, 1, 1, 1]);
    expect(steps[1]).toMatchObject({ label: 'Leader review', amount: 40, link: { perspective: 'LEADER_SESSION' } });
  });

  it('filters by team and process and leaves drafts out', () => {
    const list = [req(), req({ team: 'T2' }), req({ processStep: 'PE' }), req({ status: 'DRAFT' })];
    expect(applyFilter(list, { team: 'T1', process: 'PD' })).toEqual([list[0]]);
    expect(applyFilter(list, { team: 'ALL', process: 'ALL' })).toHaveLength(3);
  });

  it('lists the work of the current role', () => {
    const list = [req({ status: 'FEEDBACK_PENDING' }), req({ status: 'SUBMITTED' }), req({ reviewStage: 'LEADER' })];
    const lec = myWork(list, 'APPROVER', 'VH900039');
    expect(lec.find((w) => w.label === 'Reason group missing')?.count).toBe(1);
    expect(myWork(list, 'REQUESTOR', 'VH900001')[0]).toMatchObject({ label: 'Feedback needed from me', count: 1 });
    expect(myWork(list, 'REQUESTOR', 'VH000000')[0].count).toBe(0);
  });

  it('sums the spend of the month by LEC reason group with the over part', () => {
    const list = [
      req({ reviewStage: 'LEADER', reasonGroup: 'Model change' }),
      req({ status: 'APPROVED', reasonGroup: 'Model change', overPurchase: true }),
      req({ status: 'APPROVED' }),
      req(), // still at the LEC check
      req({ status: 'APPROVED', createdAt: '2026-10-01T00:00:00Z' }),
    ];
    expect(spendByGroup(list, ['2026-10', '2026-11']).find((r) => r.group === 'NONE')).toMatchObject({ count: 2, amount: 400 });
    expect(spendByGroup(list, '2026-11')).toEqual([
      { group: 'Model change', count: 2, amount: 400, overAmount: 200 },
      { group: 'NONE', count: 1, amount: 200, overAmount: 0 },
    ]);
  });

  it('gives 12 months of registered, approved, ordered and received amounts with the SG target', () => {
    const months = lastMonths('2026-12', 12);
    expect(months[0]).toBe('2026-01');
    expect(months[11]).toBe('2026-12');
    const list = [req({ status: 'FULFILLED' }), req({ status: 'REJECTED' }), req({ overPurchase: true }), req({ status: 'APPROVED' })];
    const sg = { '2026-11': { T1: { teamTarget: 500, targets: {}, overReasons: {} }, T2: { teamTarget: 300, targets: {}, overReasons: {} } } };
    const rows = monthlyOverview(list, ['2026-10', '2026-11'], sg, 'ALL');
    expect(rows[0]).toMatchObject({ count: 0, target: null });
    expect(rows[1]).toMatchObject({ count: 4, registered: 800, approved: 400, ordered: 200, received: 200, target: 800, overPct: 25, rejectPct: 25 });
    expect(monthlyOverview(list, ['2026-11'], sg, 'T2')[0].target).toBe(300);
    // The year: amounts and counts summed, the target over the months that have one.
    expect(totalOfMonths(rows)).toMatchObject({ count: 4, registered: 800, approved: 400, target: 800, overCount: 1, rejectCount: 1, overPct: 25 });
    expect(totalOfMonths([])).toMatchObject({ count: 0, target: null, overPct: 0 });
  });

  it('flags codes whose open demand available stock and WH2 could cover', () => {
    const items: Record<string, Partial<NexacroItemInfo>> = {
      QA: { onhand_qty: 30, available_qty: 8, transfer_qty: 5, po_remained_qty: 0 },
      QB: { onhand_qty: 0, available_qty: 0, transfer_qty: 0, po_remained_qty: 50 },
    };
    const lookup = (c: string) => (items[c] as NexacroItemInfo) ?? null;
    const rows = stockOfOpenCodes([req({ itemCode: 'QB' }), req({ quantity: 6 }), req({ quantity: 6 }), req({ status: 'ORDERED' }), req({ itemCode: 'QZ' })], lookup);
    // QA: 12 requested, 8 available + 5 in WH2 cover it; QB only has stock on order; QZ is unknown.
    expect(rows.map((r) => [r.code, r.demand, r.requisitions, r.coverable])).toEqual([
      ['QA', 12, 2, true],
      ['QB', 10, 1, false],
    ]);
    expect(stockOfOpenCodes([req({ quantity: 14 })], lookup)[0].coverable).toBe(false);
  });

  it('compares purchased and issued quantities by month and by code', () => {
    const list = [req({ status: 'ORDERED' }), req({ status: 'FULFILLED', itemCode: 'QB', processStep: 'PE' }), req({ status: 'APPROVED' })];
    const issues = [
      { month: '2026-11', code: 'QA', process: 'PD', team: 'T1', qty: 4 },
      { month: '2026-10', code: 'QC', process: 'PE', team: 'T1', qty: 7 },
    ];
    expect(purchaseVsIssueByMonth(list, issues, ['2026-10', '2026-11'])).toEqual([
      { key: '2026-10', purchased: 0, issued: 7 },
      { key: '2026-11', purchased: 20, issued: 4 },
    ]);
    expect(purchaseVsIssueBy(list, issues, ['2026-10', '2026-11'], 'code').map((r) => r.key)).toEqual(['QB', 'QA', 'QC']);
    expect(purchaseVsIssueBy(list, issues, ['2026-11'], 'process')).toEqual([
      { key: 'PE', purchased: 10, issued: 0 },
      { key: 'PD', purchased: 10, issued: 4 },
    ]);
  });

  it('picks the latest month with requisition data inside the window or falls back', () => {
    const months = lastMonths('2026-12', 12);
    // Empty requisitions (e.g. before async load finishes) fall back.
    expect(latestMonthWithData([], months, '2026-12')).toBe('2026-12');
    // Requisitions outside the window are ignored.
    expect(latestMonthWithData([req({ createdAt: '2025-06-01T00:00:00Z' })], months, '2026-12')).toBe('2026-12');
    // After async load completes, picks the lexicographically greatest month in `months`.
    const loaded = [
      req({ createdAt: '2026-03-15T00:00:00Z' }),
      req({ createdAt: '2026-09-02T00:00:00Z' }),
      req({ createdAt: '2026-05-20T00:00:00Z' }),
      req({ createdAt: '2027-01-01T00:00:00Z' }), // outside window
    ];
    expect(latestMonthWithData(loaded, months, '2026-12')).toBe('2026-09');
  });

  it('collects sorted unique SG teams across all months in the period', () => {
    const months = ['2026-01', '2026-06', '2026-12'];
    const sg = {
      '2026-01': { T3: { teamTarget: 100, targets: {}, overReasons: {} } },
      '2026-06': { T2: { teamTarget: 200, targets: {}, overReasons: {} } },
      '2026-12': { T1: { teamTarget: 300, targets: {}, overReasons: {} } },
      '2025-12': { T9: { teamTarget: 900, targets: {}, overReasons: {} } }, // outside months
    };
    expect(sgTeamsInPeriod(['T2', 'T1'], sg, months, 'ALL')).toEqual(['T1', 'T2', 'T3']);
    // When filtered to a single team, returns only that team.
    expect(sgTeamsInPeriod(['T2', 'T1'], sg, months, 'T2')).toEqual(['T2']);
  });

  it('splits chart target points into contiguous non-null segments', () => {
    expect(splitTargetSegments([])).toEqual([]);
    expect(
      splitTargetSegments([
        { x: 0, v: null },
        { x: 1, v: null },
      ]),
    ).toEqual([]);
    expect(
      splitTargetSegments([
        { x: 0, v: 10 },
        { x: 1, v: 20 },
        { x: 2, v: null },
        { x: 3, v: 30 }, // isolated single non-null point
        { x: 4, v: null },
        { x: 5, v: null },
        { x: 6, v: 40 },
        { x: 7, v: 50 },
      ]),
    ).toEqual([
      [
        { x: 0, v: 10 },
        { x: 1, v: 20 },
      ],
      [{ x: 3, v: 30 }],
      [
        { x: 6, v: 40 },
        { x: 7, v: 50 },
      ],
    ]);
    // Leading/trailing nulls with a single segment
    expect(
      splitTargetSegments([
        { x: 0, v: null },
        { x: 1, v: 0 }, // zero is non-null and must be kept
        { x: 2, v: null },
      ]),
    ).toEqual([[{ x: 1, v: 0 }]]);
  });
});
