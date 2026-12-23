import { describe, expect, it } from 'vitest';
import type { LecReviewerConfig } from '../types/personnel';
import type { RequisitionItem } from '../types/requisition';
import { translator } from '../i18n/translate';
import { Actor, ReviewEnv, allowedActions, applyReview, editableFields, pickReviewer, reviewPosition, stageOf } from './review';

const engineer: Actor = { employeeId: 'VH900001', name: 'Engineer', role: 'REQUESTOR' };
const lec: Actor = { employeeId: 'VH900039', name: 'LEC A', role: 'LEC' };
const admin: Actor = { employeeId: 'VH900038', name: 'Admin', role: 'ADMIN' };

const reviewers: LecReviewerConfig[] = [
  { id: 'lec-1', employeeId: 'VH900039', name: 'LEC A', title: '', team: '', assignedProcesses: ['PA', 'PB'], approvalLimitUSD: 1000, email: '', isActive: true },
  { id: 'lec-2', employeeId: 'VH900004', name: 'LEC B', title: '', team: '', assignedProcesses: ['PE'], approvalLimitUSD: 5000, email: '', isActive: true },
  { id: 'lec-3', employeeId: 'VH900023', name: 'LEC C', title: '', team: '', assignedProcesses: ['PE'], approvalLimitUSD: 5000, email: '', isActive: false },
];
const T0 = new Date('2026-11-24T00:00:00Z');
const at = (h: number) => new Date(T0.getTime() + h * 3600000);
const env = (now = T0, o: Partial<ReviewEnv> = {}): ReviewEnv => ({ now, reviewers, makeId: () => 'e1', ...o });
const req = (o: Partial<RequisitionItem> = {}): RequisitionItem => ({
  id: 'r1', code: 'REQ-2026-101', itemCode: 'QX', title: 'Part', category: '', quantity: 10, unit: 'EA', estimatedPrice: 50, currency: 'USD',
  status: 'SUBMITTED', priority: 'HIGH', department: 'Team 2', requestedBy: 'VH900001 (Engineer)', requestorEmployeeId: 'VH900001',
  createdAt: '2026-11-23T20:00:00Z', processStep: 'PA', usageStart: '2027-01-10', usageEnd: '2027-01-20', ...o,
});
const ok = (r: ReturnType<typeof applyReview>) => {
  if (!r.ok) throw new Error(r.error);
  return r.req;
};
const last = <T,>(list?: T[]) => list?.slice(-1)[0];

describe('the full review: LEC -> leader -> requestor confirms -> cost team -> LEC confirms', () => {
  it('walks every step', () => {
    let r = ok(applyReview(req(), 'START_REVIEW', {}, lec, env()));
    expect(reviewPosition(r)).toBe('LEC review');
    r = ok(applyReview(r, 'APPROVE', {}, lec, env()));
    expect(r).toMatchObject({ status: 'UNDER_REVIEW', reviewStage: 'LEADER', approvedQuantity: 10 });

    // Leader review is offline; LEC enters the leader's decision, here with a lower quantity.
    expect(applyReview(r, 'LEADER_DECISION', { outcome: 'APPROVE' }, lec, env())).toEqual({ ok: false, error: 'Enter the leader who reviewed it' });
    expect(applyReview(r, 'LEADER_DECISION', { outcome: 'APPROVE', onBehalfOf: 'Ho Minh Chi', approvedQty: 8 }, lec, env()).ok).toBe(false);
    r = ok(applyReview(r, 'LEADER_DECISION', { outcome: 'APPROVE', onBehalfOf: 'Ho Minh Chi', approvedQty: 8, note: 'Two heads share' }, lec, env(at(1))));
    expect(r).toMatchObject({ status: 'FEEDBACK_PENDING', reviewStage: 'REQUESTOR_CONFIRM', approvedQuantity: 8 });
    expect(r.leaderDecision).toMatchObject({ outcome: 'APPROVE', by: 'Ho Minh Chi', enteredBy: 'LEC A', quantity: 8 });
    expect(reviewPosition(r)).toBe('Requestor confirms');

    // The requestor confirms the final content; nothing is editable at this step.
    expect(allowedActions(r, engineer)).toEqual(['CONFIRM', 'DISPUTE', 'WITHDRAW', 'UPDATE_USAGE', 'CHANGE_CODE', 'COMMENT']);
    expect(editableFields(r, engineer)).toEqual([]);
    r = ok(applyReview(r, 'CONFIRM', {}, engineer, env(at(3))));
    expect(r).toMatchObject({ status: 'UNDER_REVIEW', reviewStage: 'COST' });

    // Cost team through LEC, then LEC confirms.
    r = ok(applyReview(r, 'COST_DECISION', { outcome: 'APPROVE', onBehalfOf: 'Cost team (Lan)', unitPrice: 45 }, lec, env(at(4))));
    expect(r).toMatchObject({ reviewStage: 'LEC_CONFIRM', estimatedPrice: 45 });
    r = ok(applyReview(r, 'APPROVE', {}, lec, env(at(5))));
    expect(r).toMatchObject({ status: 'APPROVED', reviewStage: 'DONE', approvedQuantity: 8, reviewerName: 'LEC A' });
    expect(r.reviewHistory?.map((e) => e.action)).toEqual(['START_REVIEW', 'APPROVE', 'LEADER_DECISION', 'CONFIRM', 'COST_DECISION', 'APPROVE']);
    expect(r.reviewHistory?.map((e) => e.stage)).toEqual(['LEC', 'LEC', 'LEADER', 'REQUESTOR_CONFIRM', 'COST', 'LEC_CONFIRM']);
  });

  it('loops back when the leader asks for changes: requestor corrects, LEC checks and reports again', () => {
    let r = ok(applyReview(req({ status: 'UNDER_REVIEW', reviewStage: 'LEADER' }), 'LEADER_DECISION', { outcome: 'CHANGES', onBehalfOf: 'Leader', note: 'Use the machine of head 2', fields: ['emNo'] }, lec, env()));
    expect(r).toMatchObject({ status: 'FEEDBACK_PENDING', reviewStage: 'LEADER', infoRequestedFields: ['emNo'] });
    expect(reviewPosition(r)).toBe('Waiting for requestor (leader review)');
    expect(last(r.feedbacks)).toMatchObject({ actionTaken: 'REQUEST_INFO', message: 'Leader asks for changes: Use the machine of head 2' });
    r = ok(applyReview(r, 'RESUBMIT', { changes: { machineName: 'HEAD-2' } }, engineer, env()));
    expect(r).toMatchObject({ status: 'UNDER_REVIEW', reviewStage: 'LEADER', revision: 2 });
    expect(allowedActions(r, lec)).toContain('LEADER_DECISION');
  });

  it('lets the requestor dispute the leader result, back to the leader review', () => {
    const r = req({ status: 'FEEDBACK_PENDING', reviewStage: 'REQUESTOR_CONFIRM' });
    expect(applyReview(r, 'DISPUTE', {}, engineer, env()).ok).toBe(false);
    expect(ok(applyReview(r, 'DISPUTE', { note: '8 is not enough for 3 heads' }, engineer, env()))).toMatchObject({ status: 'UNDER_REVIEW', reviewStage: 'LEADER' });
  });

  it('handles cost team questions and rejections through LEC', () => {
    const cost = req({ status: 'UNDER_REVIEW', reviewStage: 'COST' });
    expect(applyReview(cost, 'COST_DECISION', { outcome: 'CHANGES', onBehalfOf: 'Cost team' }, lec, env())).toEqual({ ok: false, error: "Enter the cost team's feedback" });
    const q = ok(applyReview(cost, 'COST_DECISION', { outcome: 'CHANGES', onBehalfOf: 'Cost team', note: 'Why not repair?', fields: [] }, lec, env()));
    expect(q).toMatchObject({ status: 'FEEDBACK_PENDING', reviewStage: 'COST' });
    const no = ok(applyReview(cost, 'COST_DECISION', { outcome: 'REJECT', onBehalfOf: 'Cost team', note: 'Budget closed' }, lec, env()));
    expect(no).toMatchObject({ status: 'REJECTED', reviewDecisionNotes: 'Cost team: Budget closed' });
  });
});

describe('rules', () => {
  it('offers each side only its actions for the current step', () => {
    expect(allowedActions(req(), lec)).toEqual(['START_REVIEW', 'REQUEST_INFO', 'APPROVE', 'REJECT', 'REASSIGN', 'MARK_OVER', 'RECLASSIFY', 'ACTIVE_CODE', 'QUOTE', 'CHANGE_CODE', 'COMMENT']);
    expect(allowedActions(req(), engineer)).toEqual(['WITHDRAW', 'UPDATE_USAGE', 'CHANGE_CODE', 'COMMENT']);
    expect(allowedActions(req({ status: 'UNDER_REVIEW', reviewStage: 'LEADER' }), lec)).toEqual(['LEADER_DECISION', 'REQUEST_INFO', 'REJECT', 'REASSIGN', 'MARK_OVER', 'RECLASSIFY', 'CHANGE_CODE', 'COMMENT']);
    expect(allowedActions(req({ status: 'UNDER_REVIEW', reviewStage: 'COST' }), lec)).toEqual(['COST_DECISION', 'REQUEST_INFO', 'REJECT', 'REASSIGN', 'CHANGE_CODE', 'COMMENT']);
    expect(allowedActions(req({ requestorEmployeeId: 'VH900038' }), admin)).toEqual(['WITHDRAW', 'UPDATE_USAGE', 'CHANGE_CODE', 'COMMENT']);
    expect(allowedActions(req({ status: 'ORDERED' }), engineer)).toEqual(['UPDATE_USAGE', 'COMMENT']);
    expect(allowedActions(req({ status: 'FULFILLED' }), engineer)).toEqual(['COMMENT']);
    expect(stageOf(req({ status: 'APPROVED' }))).toBe('DONE');
  });

  it('keeps a Stop PO code or a code without a price out of the monthly appraisal until LEC sorts it out', () => {
    const stop = req({ activeCode: { status: 'NEEDED' } });
    expect(applyReview(stop, 'APPROVE', {}, lec, env())).toMatchObject({ ok: false });
    expect(applyReview(stop, 'ACTIVE_CODE', { activeStatus: 'REQUESTED' }, lec, env())).toMatchObject({ ok: false });
    const asked = ok(applyReview(stop, 'ACTIVE_CODE', { activeStatus: 'REQUESTED', contact: 'Master A' }, lec, env()));
    expect(asked.activeCode).toMatchObject({ status: 'REQUESTED', contact: 'Master A' });
    const active = ok(applyReview(asked, 'ACTIVE_CODE', { activeStatus: 'ACTIVE' }, lec, env()));
    expect(ok(applyReview(active, 'APPROVE', {}, lec, env())).reviewStage).toBe('LEADER');

    const noPrice = req({ quote: { status: 'NEEDED' }, estimatedPrice: 0 });
    expect(applyReview(noPrice, 'APPROVE', {}, lec, env())).toMatchObject({ ok: false });
    expect(ok(applyReview({ ...noPrice, urgent: true }, 'APPROVE', {}, lec, env())).reviewStage).toBe('LEADER');
    expect(applyReview(noPrice, 'QUOTE', { quoteStatus: 'RECEIVED' }, lec, env())).toMatchObject({ ok: false });
    const priced = ok(applyReview(noPrice, 'QUOTE', { quoteStatus: 'RECEIVED', unitPrice: 12.5 }, lec, env()));
    expect(priced).toMatchObject({ estimatedPrice: 12.5, registeredUnitPrice: 0, quote: { status: 'RECEIVED', unitPrice: 12.5 } });
    expect(ok(applyReview(priced, 'APPROVE', {}, lec, env())).reviewStage).toBe('LEADER');
  });

  it('lets LEC classify the demand reason again, logged', () => {
    const r = req({ demandType: 'PM' });
    expect(applyReview(r, 'RECLASSIFY', { changes: { demandType: 'PM' } }, lec, env())).toMatchObject({ ok: false });
    expect(applyReview(r, 'RECLASSIFY', { changes: { demandType: 'BM' } }, engineer, env())).toMatchObject({ ok: false });
    const out = ok(applyReview(r, 'RECLASSIFY', { changes: { demandType: 'BM' }, note: 'Breakdown on line 2' }, lec, env()));
    expect(out.demandType).toBe('BM');
    expect(out.changeLog?.[out.changeLog.length - 1]).toMatchObject({ field: 'demandType', from: 'PM', to: 'BM' });
  });

  it("sets LEC's reason group and keeps the requestor's demand reason, logged", () => {
    const r = req({ demandType: 'PM' });
    expect(applyReview(r, 'RECLASSIFY', { changes: { reasonGroup: '' } }, lec, env())).toMatchObject({ ok: false });
    const out = ok(applyReview(r, 'RECLASSIFY', { changes: { reasonGroup: 'WEAR' } }, lec, env()));
    expect(out).toMatchObject({ demandType: 'PM', reasonGroup: 'WEAR' });
    expect(out.changeLog?.[out.changeLog.length - 1]).toMatchObject({ field: 'reasonGroup', to: 'WEAR' });
    expect(applyReview(out, 'RECLASSIFY', { changes: { reasonGroup: 'WEAR' } }, lec, env())).toMatchObject({ ok: false });
    // An empty group clears the one set, logged too.
    const cleared = ok(applyReview(out, 'RECLASSIFY', { changes: { reasonGroup: '' } }, lec, env()));
    expect(cleared.reasonGroup).toBeUndefined();
    expect(cleared.changeLog?.[cleared.changeLog.length - 1]).toMatchObject({ field: 'reasonGroup', from: 'WEAR' });
  });

  it('waits for the requestor and goes back to the LEC on resubmit', () => {
    const asked = ok(applyReview(req(), 'REQUEST_INFO', { note: 'Quantity looks high', fields: ['quantity'] }, lec, env()));
    expect(asked).toMatchObject({ status: 'FEEDBACK_PENDING', reviewStage: 'LEC', infoRequestedFields: ['quantity'] });
    expect(applyReview(asked, 'RESUBMIT', { changes: { demandType: 'BM' } }, engineer, env())).toEqual({ ok: false, error: 'LEC did not ask to change demandType' });
    const back = ok(applyReview(asked, 'RESUBMIT', { note: 'Reduced', changes: { quantity: 6 } }, engineer, env(at(3))));
    expect(back).toMatchObject({ status: 'UNDER_REVIEW', quantity: 6, revision: 2, infoRequestedFields: undefined });
    expect(back.changeLog).toEqual([{ revision: 2, field: 'quantity', from: '10', to: '6', by: 'Engineer', at: at(3).toISOString() }]);
  });

  it('runs validation before a resubmission', () => {
    const asked = ok(applyReview(req(), 'REQUEST_INFO', { note: 'Check the machine', fields: [] }, lec, env()));
    const r = applyReview(asked, 'RESUBMIT', { changes: { machineName: 'BAD' } }, engineer, env(T0, { validate: () => ['Machine is not in the EM No master'] }));
    expect(r).toEqual({ ok: false, error: 'Fix before resubmitting: Machine is not in the EM No master' });
  });

  it('checks the approval limit at the final LEC confirmation', () => {
    const big = req({ quantity: 30, estimatedPrice: 50, status: 'UNDER_REVIEW', reviewStage: 'LEC_CONFIRM' });
    expect(applyReview(big, 'APPROVE', {}, lec, env())).toEqual({ ok: false, error: '$1500.00 is above your approval limit of $1000.00; an admin must approve' });
    expect(applyReview(big, 'APPROVE', {}, admin, env()).ok).toBe(true);
    // Passing the first LEC review is not the final approval: no limit there.
    expect(ok(applyReview(req({ quantity: 30 }), 'APPROVE', {}, lec, env())).reviewStage).toBe('LEADER');
  });

  it('blocks self-review, closed requisitions and empty reasons', () => {
    expect(applyReview(req({ requestorEmployeeId: 'VH900039' }), 'APPROVE', {}, lec, env())).toEqual({ ok: false, error: 'You cannot review your own requisition' });
    expect(applyReview(req({ status: 'REJECTED' }), 'APPROVE', {}, lec, env())).toMatchObject({ ok: false, error: expect.stringMatching(/review is closed/) });
    expect(applyReview(req(), 'REJECT', { note: ' ' }, lec, env())).toEqual({ ok: false, error: 'Give a reason for the rejection' });
    expect(applyReview(req(), 'APPROVE', { approvedQty: 4 }, lec, env())).toEqual({ ok: false, error: 'Give a reason for approving a lower quantity' });
  });

  it('keeps comments and reassignment from changing the status', () => {
    const c = ok(applyReview(req({ status: 'ORDERED' }), 'COMMENT', { note: 'ETA moved' }, lec, env()));
    expect(c.status).toBe('ORDERED');
    expect(last(c.feedbacks)?.actionTaken).toBeUndefined();
    expect(ok(applyReview(req(), 'REASSIGN', { reviewer: { employeeId: 'VH900004', name: 'LEC B' } }, lec, env()))).toMatchObject({ status: 'SUBMITTED', assignedReviewer: 'LEC B' });
    expect(applyReview(req(), 'REASSIGN', { reviewer: { employeeId: 'VH900001', name: 'Engineer' } }, lec, env()).ok).toBe(false);
  });

  it('lets the requestor move the usage dates with a reason, until the goods are received', () => {
    const ordered = req({ status: 'ORDERED' });
    expect(applyReview(ordered, 'UPDATE_USAGE', { changes: { usageStart: '2027-02-01', usageEnd: '2027-02-10' } }, engineer, env())).toEqual({
      ok: false,
      error: 'Give a reason for changing the usage dates',
    });
    expect(applyReview(ordered, 'UPDATE_USAGE', { note: 'x', changes: { usageStart: '2026-11-01' } }, engineer, env()).ok).toBe(false);
    const moved = ok(applyReview(ordered, 'UPDATE_USAGE', { note: 'Line build delayed', changes: { usageStart: '2027-02-01', usageEnd: '2027-02-10' } }, engineer, env()));
    expect(moved).toMatchObject({ status: 'ORDERED', usageStart: '2027-02-01', usageEnd: '2027-02-10' });
    expect(moved.changeLog?.map((c) => [c.field, c.from, c.to])).toEqual([
      ['usageStart', '2027-01-10', '2027-02-01'],
      ['usageEnd', '2027-01-20', '2027-02-10'],
    ]);
    expect(last(moved.feedbacks)?.message).toBe('Usage plan 2027-01-10 – 2027-01-20 → 2027-02-01 – 2027-02-10. Reason: Line build delayed');
    expect(applyReview(ordered, 'UPDATE_USAGE', { note: 'x' }, lec, env()).ok).toBe(false);
  });

  it('lets the requestor withdraw an open requisition', () => {
    expect(ok(applyReview(req({ status: 'FEEDBACK_PENDING' }), 'WITHDRAW', {}, engineer, env()))).toMatchObject({ status: 'WITHDRAWN' });
    expect(applyReview(req({ status: 'APPROVED' }), 'WITHDRAW', {}, engineer, env()).ok).toBe(false);
  });
});

describe('assignment', () => {
  it('assigns the active LEC of the process with the fewest open reviews', () => {
    expect(pickReviewer('PA', reviewers)?.name).toBe('LEC A');
    expect(pickReviewer('PE', reviewers)?.name).toBe('LEC B');
    expect(pickReviewer('PD', reviewers)?.name).toBe('LEC A');
    expect(pickReviewer('PD', reviewers, new Map([['VH900039', 5]]))?.name).toBe('LEC B');
  });
});

describe('changing the code until the PO request', () => {
  const item = (code: string, o: Record<string, unknown> = {}) =>
    ({ item_code: code, description: `Part ${code}`, unit_price_sp: 12, uom: 'EA', catalog_group: 'Q4.Test', min_order_qty: 2, interlock_stop_po: false, interlock_disuse: false, ...o }) as never;
  const catalog: Record<string, unknown> = { QX: item('QX'), QCI: item('QCI'), QSTOP: item('QSTOP', { interlock_stop_po: true }) };
  const lookup = (c: string) => (catalog[c] as never) ?? null;
  const e = () => env(T0, { lookup });

  it('buys the substitute instead, keeps the code first chosen and can go back', () => {
    let r = ok(applyReview(req({ status: 'UNDER_REVIEW', customName: 'Old name' }), 'CHANGE_CODE', { newCode: 'qci', relation: 'CI' }, engineer, e()));
    expect(r).toMatchObject({ itemCode: 'QCI', title: 'Part QCI', estimatedPrice: 12, moq: 2, substituteCode: 'QX', substituteType: 'CI', customName: undefined });
    expect(last(r.reviewHistory)).toMatchObject({ action: 'CHANGE_CODE', note: 'Code QX → QCI' });
    expect(last(r.changeLog)).toMatchObject({ field: 'itemCode', from: 'QX', to: 'QCI' });
    r = ok(applyReview(r, 'CHANGE_CODE', { newCode: 'QX', relation: 'CUSTOM', note: 'Back' }, lec, e()));
    expect(r).toMatchObject({ itemCode: 'QX', substituteCode: undefined, substituteType: undefined });
  });

  it('refuses codes that cannot be bought and a custom code without a reason', () => {
    const r = req({ status: 'APPROVED' });
    expect(applyReview(r, 'CHANGE_CODE', { newCode: 'QSTOP', relation: 'GROUP' }, engineer, e())).toEqual({ ok: false, error: 'QSTOP cannot be ordered (Stop PO)' });
    expect(applyReview(r, 'CHANGE_CODE', { newCode: 'QNONE' }, engineer, e())).toEqual({ ok: false, error: 'QNONE is not in the catalog' });
    expect(applyReview(r, 'CHANGE_CODE', { newCode: 'QCI' }, engineer, e())).toEqual({ ok: false, error: 'Give the reason for buying another code' });
    expect(applyReview(r, 'CHANGE_CODE', { newCode: 'QX', relation: 'CI' }, engineer, e())).toEqual({ ok: false, error: 'QX is the code bought now' });
  });

  it('is closed once the PO request went to EMS', () => {
    expect(allowedActions(req({ status: 'APPROVED' }), engineer)).toContain('CHANGE_CODE');
    expect(allowedActions(req({ status: 'APPROVED', systemRequested: true }), engineer)).not.toContain('CHANGE_CODE');
    expect(allowedActions(req({ status: 'APPROVED', emsPrvNo: 'Q2611-0000001' }), lec)).not.toContain('CHANGE_CODE');
    expect(allowedActions(req({ status: 'ORDERED' }), engineer)).not.toContain('CHANGE_CODE');
  });
});

describe('language', () => {
  it('words refusals and the review position with the translator it is given', () => {
    const vi = translator('vi');
    expect(applyReview(req(), 'COMMENT', {}, lec, env(T0, { t: vi }))).toEqual({ ok: false, error: 'Hãy viết bình luận' });
    expect(applyReview(req(), 'APPROVE', {}, engineer, env(T0, { t: vi }))).toEqual({ ok: false, error: 'Bạn không thể duyệt yêu cầu mua của chính mình' });
    expect(reviewPosition(req(), vi)).toBe('Chờ LEC');
    expect(reviewPosition(req({ status: 'UNDER_REVIEW' }), vi)).toBe('LEC duyệt');
  });
});
