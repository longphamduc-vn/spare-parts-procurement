import { describe, expect, it } from 'vitest';
import type { RequisitionItem } from '../types/requisition';
import { translator } from '../i18n/translate';
import { NEXACRO_ITEMS_DB, type NexacroItemInfo } from '../data/nexacroItems';
import type { Actor, ReviewEnv } from './review';
import {
  agendaRows,
  agendaSections,
  applyLeaderSession,
  briefing,
  buildAgenda,
  defaultSessionCode,
  groupBriefing,
  leaderQueue,
  overReasonOptions,
  requestDetails,
  stockPicture,
  stockText,
  summarize,
} from './leaderReview';
import { applyReview } from './review';

const lec: Actor = { employeeId: 'VH900039', name: 'LEC A', role: 'LEC' };
const env: ReviewEnv = { now: new Date('2026-11-24T09:00:00Z'), reviewers: [], makeId: () => 'e1' };
let n = 0;
const req = (o: Partial<RequisitionItem> = {}): RequisitionItem => ({
  id: `r${++n}`, code: `REQ-${n}`, itemCode: 'QA', title: 'Sensor', category: '', quantity: 10, unit: 'EA', estimatedPrice: 20, currency: 'USD',
  status: 'UNDER_REVIEW', reviewStage: 'LEADER', priority: 'HIGH', department: 'Team 2', requestedBy: 'VH900001', requestorName: 'Engineer A',
  requestorEmployeeId: 'VH900001', createdAt: '2026-11-20T00:00:00Z', processStep: 'PD', machineLines: ['Line #601', 'Line #602'],
  demandType: 'BM', problemDescription: 'Sensor signal drops', currentSituation: 'Borrowed from line 202', quantityLogicText: 'Broken 10ea',
  ...o,
});
const session = (decisions = {}) => ({ code: 'LR-261124', date: '2026-11-24', leader: 'Team Lead', decisions });

describe('leader review agenda', () => {
  it('takes only requisitions waiting at the leader step', () => {
    const waiting = req();
    const list = [waiting, req({ reviewStage: 'LEC' }), req({ status: 'FEEDBACK_PENDING', reviewStage: 'REQUESTOR_CONFIRM' }), req({ status: 'APPROVED' })];
    expect(leaderQueue(list)).toEqual([waiting]);
  });

  it('groups requests for the same part and flags what the leader must discuss', () => {
    const a = req({ quantity: 6, requestorName: 'Engineer A' });
    const b = req({ itemCode: 'qa', quantity: 4, requestorName: 'Engineer B', quantityLogicText: '' });
    const c = req({ itemCode: 'QB', quantity: 2, estimatedPrice: 600, overPurchase: true });
    const d = req({ itemCode: 'QC', quantity: 1, estimatedPrice: 5 });
    const agenda = buildAgenda([a, b, c, d]);

    const qa = agenda.find((g) => g.key === 'QA')!;
    expect(qa.requisitions.map((r) => r.id)).toEqual([a.id, b.id]);
    expect(qa).toMatchObject({ quantity: 10, amount: 200 });
    expect(qa.flags).toEqual(['NO_LOGIC', 'SEVERAL_REQUESTS']);
    // Over purchase comes from the mark, never guessed from stock.
    expect(agenda.find((g) => g.key === 'QB')!.flags).toEqual(['OVER_PURCHASE', 'HIGH_AMOUNT']);
    expect(agenda[agenda.length - 1].key).toBe('QC'); // nothing to discuss: last

    expect(summarize(agenda)).toMatchObject({ items: 3, requisitions: 4, amount: 1405, overPurchase: 1, flagged: 2 });
  });

  it('writes the briefing from everything the requestor entered, items separated like the EMS comments', () => {
    const r = req({
      ebomEmNo: 'FABTEST0000101', lineRunningStatus: 'DEGRADED', bufferQuantityOnLine: 2, moq: 5, usageStart: '2026-12-01', usageEnd: '2026-12-15',
      overPurchase: true, overPurchaseReason: 'Setup', substituteType: 'CI', substituteCode: 'QB', substituteReason: 'Same fit',
    });
    expect(briefing(r, (c) => (c === 'BM' ? 'Breakdown' : c)).split('\n')).toEqual([
      'Name: Sensor',
      'Requestor: Engineer A, Team 2',
      '1. Reason: Breakdown, HIGH',
      '2. Line: Line #601, Line #602, Process: PD, EM No: FABTEST0000101',
      '3. Problem: Sensor signal drops',
      '4. Line situation: Borrowed from line 202 · Running degraded · buffer 2 EA',
      '5. Logic: Broken 10ea → 10 EA → MOQ 5',
      '6. Usage plan: 2026-12-01 – 2026-12-15',
      '7. Over purchase: Yes – Setup',
      'Code change: replaces QB (CI) – Same fit',
    ]);
    expect(briefing(req())).toContain('7. Over purchase: No');
    const g = buildAgenda([req(), req({ requestorName: 'Engineer B' })])[0];
    expect(groupBriefing(g).split('\n---\n')).toHaveLength(2);
  });

  it('offers the default common reasons plus the ones LEC used before', () => {
    const used = [req({ overPurchase: true, overPurchaseReason: 'War stock' }), req({ overPurchase: true, overPurchaseReason: 'MP' })];
    expect(overReasonOptions(used)).toEqual(expect.arrayContaining(['MP', 'Setup', 'War stock']));
    expect(overReasonOptions(used).filter((o) => o === 'MP')).toHaveLength(1);
  });

  it('makes a session code from the meeting date', () => {
    expect(defaultSessionCode('2026-11-24')).toBe('LR-261124');
  });
});

describe('recording the leader review meeting', () => {
  it('approves every item without an exception and records the exceptions', () => {
    const a = req();
    const b = req({ quantity: 8 });
    const c = req();
    const other = req({ reviewStage: 'LEC' });
    const result = applyLeaderSession([a, b, c, other], [a.id, b.id, c.id], session({
      [b.id]: { outcome: 'APPROVE', approvedQty: 5, note: 'Use 5, stock covers the rest' },
      [c.id]: { outcome: 'CHANGES', note: 'Split per line', fields: ['quantity'] },
    }), lec, env);
    if (!result.ok) throw new Error(result.errors.join('; '));
    expect(result.counts).toEqual({ APPROVE: 2, CHANGES: 1, REJECT: 0 });

    const [ra, rb, rc, ro] = result.reqs;
    expect(ra).toMatchObject({ status: 'FEEDBACK_PENDING', reviewStage: 'REQUESTOR_CONFIRM' });
    expect(ra.leaderDecision).toMatchObject({ outcome: 'APPROVE', by: 'Team Lead', enteredBy: 'LEC A', sessionCode: 'LR-261124', sessionDate: '2026-11-24' });
    expect(ra.reviewHistory?.slice(-1)[0]?.note).toContain('[LR-261124]');
    expect(rb).toMatchObject({ approvedQuantity: 5 });
    expect(rb.leaderDecision?.note).toBe('Use 5, stock covers the rest');
    expect(rc).toMatchObject({ status: 'FEEDBACK_PENDING', reviewStage: 'LEADER', infoRequestedFields: ['quantity'] });
    expect(ro).toBe(other);
  });

  it('LEC marks over purchases with a common reason in the LEC review, before the meeting', () => {
    const r = req({ status: 'UNDER_REVIEW', reviewStage: 'LEC' });
    expect(applyReview(r, 'MARK_OVER', { overPurchase: true }, lec, env)).toEqual({ ok: false, error: 'Give the common over purchase reason' });
    const marked = applyReview(r, 'MARK_OVER', { overPurchase: true, note: 'Setup' }, lec, env);
    if (!marked.ok) throw new Error(marked.error);
    expect(marked.req).toMatchObject({ overPurchase: true, overPurchaseReason: 'Setup' });
    expect(marked.req.reviewHistory?.slice(-1)[0]).toMatchObject({ action: 'MARK_OVER', note: 'Over purchase: Setup' });
    expect(marked.req.feedbacks).toBeUndefined(); // not a message to the requestor
    const cleared = applyReview(marked.req, 'MARK_OVER', { overPurchase: false }, lec, env);
    expect(cleared.ok && [cleared.req.overPurchase, cleared.req.overPurchaseReason]).toEqual([undefined, undefined]);
    // The requestor does not mark it, and it is fixed once the leader has decided.
    expect(applyReview(r, 'MARK_OVER', { overPurchase: true, note: 'MP' }, { ...lec, employeeId: 'VH900001', role: 'REQUESTOR' }, env).ok).toBe(false);
    expect(applyReview({ ...r, status: 'FEEDBACK_PENDING', reviewStage: 'REQUESTOR_CONFIRM' }, 'MARK_OVER', { overPurchase: true, note: 'MP' }, lec, env).ok).toBe(false);
  });

  it('records nothing when one decision is invalid', () => {
    const a = req();
    const b = req();
    const result = applyLeaderSession([a, b], [a.id, b.id], session({ [b.id]: { outcome: 'REJECT' } }), lec, env);
    expect(result).toEqual({ ok: false, errors: [`${b.code}: Enter the leader's feedback`] });
  });

  it('needs the leader and the requisitions', () => {
    const a = req();
    expect(applyLeaderSession([a], [], { ...session(), leader: ' ' }, lec, env)).toEqual({
      ok: false,
      errors: ['Enter the leader who held the review', 'No requisitions in the session'],
    });
  });

  it('exports every requestor field and the decisions for Excel', () => {
    const a = req({ overPurchase: true, overPurchaseReason: 'MP' });
    const rows = agendaRows(buildAgenda([a]), session({ [a.id]: { outcome: 'APPROVE', approvedQty: 7, note: 'ok' } }));
    const row = Object.fromEntries(rows[0].map((h, i) => [h, rows[1][i]]));
    expect(row).toMatchObject({
      Session: 'LR-261124', Item: 'QA', Requisition: a.code, Problem: 'Sensor signal drops', 'Line situation': 'Borrowed from line 202',
      'Quantity logic': 'Broken 10ea', 'Over purchase': 'Y', 'Over purchase reason': 'MP',
      Decision: 'APPROVE', 'Approved qty': 7, 'Leader feedback': 'ok',
    });
  });
});

describe('stock picture for the leader', () => {
  const part = (o: Partial<NexacroItemInfo> = {}): NexacroItemInfo => ({
    ...NEXACRO_ITEMS_DB['QCAC06726'],
    item_code: 'QA', uom: 'EA', onhand_qty: 12, allocated_qty: 4, available_qty: 8, transfer_qty: 3, wait_repair_qty: 1,
    po_remained_qty: 0, po_standby_qty: 0, request_qty: 0,
    ...o,
  });

  it('shows stock, incoming and other open requests next to the quantity asked', () => {
    const a = req({ quantity: 10 });
    const other = req({ status: 'APPROVED', reviewStage: undefined, quantity: 5, code: 'REQ-OTHER' });
    const closed = req({ status: 'FULFILLED', quantity: 50 });
    const g = buildAgenda([a])[0];
    const s = stockPicture(g, () => part({ po_remained_qty: 6 }), [a, other, closed])!;
    expect(s).toMatchObject({ asked: 10, onhand: 12, available: 8, wh2: 3, onOrder: 6, otherOpenQty: 5, covers: true });
    expect(s.otherOpen.map((o) => o.code)).toEqual(['REQ-OTHER']);
    expect(stockText(s)).toBe('On hand 12 EA (available 8, allocated 4) · WH2 3 · wait repair 1 · on order 6 · other open requests 5 (REQ-OTHER)');
    expect(stockPicture(g, () => null)).toBeNull();
  });

  it('flags items stock could cover or that are already on order, and puts the stock in the briefing and export', () => {
    const a = req({ quantity: 10 });
    const lookup = () => part({ po_remained_qty: 2 });
    const g = buildAgenda([a], undefined, lookup)[0];
    expect(g.flags).toEqual(['STOCK_COVERS', 'ON_ORDER']);
    expect(buildAgenda([req({ quantity: 20 })], undefined, () => part())[0].flags).not.toContain('STOCK_COVERS');
    const s = stockPicture(g, lookup);
    expect(groupBriefing(g, undefined, s).split('\n')[0]).toMatch(/^Stock: On hand 12 EA/);
    const rows = agendaRows([g], session(), undefined, () => s);
    const row = Object.fromEntries(rows[0].map((h, i) => [h, rows[1][i]]));
    expect(row).toMatchObject({ 'On hand': 12, Available: 8, WH2: 3, 'On order': 2, 'Other open requests': 0 });
  });
});

describe('agenda sections', () => {
  it('splits by process and by reason, largest amount first, with over purchase reasons counted', () => {
    const a = req({ processStep: 'PE', demandType: 'BM', reasonGroup: 'DAMAGE', quantity: 1, estimatedPrice: 50 });
    const b = req({ processStep: 'PF', demandType: 'MP', reasonGroup: 'PM', quantity: 10, estimatedPrice: 20, overPurchase: true, overPurchaseReason: 'MOQ' });
    const c = req({ processStep: 'PF', demandType: 'BM', reasonGroup: 'DAMAGE', itemCode: 'QB', quantity: 1, estimatedPrice: 30, overPurchase: true, overPurchaseReason: 'MOQ' });
    const d = req({ processStep: undefined, demandType: undefined, itemCode: 'QC', quantity: 1, estimatedPrice: 1 });

    const byProcess = agendaSections([a, b, c, d], 'PROCESS');
    expect(byProcess.map((s) => [s.key, s.amount])).toEqual([['PF', 230], ['PE', 50], ['—', 1]]);
    expect(byProcess[0].agenda.map((g) => g.key)).toEqual(['QA', 'QB']);
    expect(byProcess[0].overReasons).toEqual([{ reason: 'MOQ', count: 2 }]);

    const byReason = agendaSections([a, b, c, d], 'REASON');
    // By LEC's reason group, not the requestor's demand reason.
    expect(byReason.map((s) => s.key)).toEqual(['PM', 'DAMAGE', 'NONE']);
    expect(byReason.find((s) => s.key === 'DAMAGE')!.requisitions).toEqual([a, c]);

    const one = agendaSections([a, b, c, d], 'ITEM');
    expect(one).toHaveLength(1);
    expect(one[0].agenda).toEqual(buildAgenda([a, b, c, d]));
  });
});

describe('request details', () => {
  const r = { id: 'r1', code: 'R1', title: 'Part', quantity: 2, unit: 'EA', overPurchase: false, lineRunningStatus: 'STALLED' } as RequisitionItem;

  it('keeps the English briefing by default (it goes into the EMS comment)', () => {
    expect(requestDetails(r).find((d) => d.label === '7. Over purchase')?.value).toBe('No');
  });

  it('labels the details in the translator language on screen', () => {
    const details = requestDetails(r, undefined, translator('vi'));
    expect(details.find((d) => d.label === '7. Mua vượt')?.value).toBe('Không');
    expect(details.find((d) => d.label === '4. Tình trạng line')?.value).toBe('Line dừng');
  });
});
