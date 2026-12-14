import { describe, expect, it } from 'vitest';
import type { RequisitionItem } from '../types/requisition';
import { codeGroups, daysSince, lecCheck, lecCheckOrder, matchesReadiness, priceStep } from './lecCheck';

const req = (o: Partial<RequisitionItem> = {}): RequisitionItem =>
  ({
    id: 'r1',
    code: 'REQ-1',
    title: 'Part',
    category: 'x',
    quantity: 2,
    unit: 'EA',
    estimatedPrice: 10,
    currency: 'USD',
    status: 'UNDER_REVIEW',
    priority: 'MEDIUM',
    department: 'T1',
    requestedBy: 'A',
    createdAt: '2026-12-01T00:00:00Z',
    reviewStage: 'LEC',
    ...o,
  }) as RequisitionItem;

describe('lecCheck', () => {
  it('is ready with full information, no Stop PO and a price', () => {
    const c = lecCheck(req());
    expect(c).toMatchObject({ info: 'OK', active: 'NOT_NEEDED', price: 'OK', ready: true, holder: 'LEC', priceSource: 'REFERENCE', missing: [] });
  });

  it('says what is missing and who holds the requisition', () => {
    expect(lecCheck(req({ status: 'FEEDBACK_PENDING' }))).toMatchObject({ ready: false, holder: 'REQUESTOR' });
    const ac = lecCheck(req({ activeCode: { status: 'REQUESTED', requestedAt: '2026-12-04T00:00:00Z' }, quote: { status: 'NEEDED' }, estimatedPrice: 0 }));
    expect(ac).toMatchObject({ active: 'WAITING', price: 'NEEDED', ready: false, holder: 'MASTER_CODE', priceSource: 'NONE', missing: ['Active Code', 'price'] });
    expect(lecCheck(req({ quote: { status: 'REQUESTED', requestedAt: '2026-12-05T00:00:00Z' } })).holder).toBe('PURCHASER');
    expect(lecCheck(req({ quote: { status: 'RECEIVED', unitPrice: 5 } }))).toMatchObject({ ready: true, priceSource: 'QUOTE' });
  });

  it('lets an urgent requisition go without the price', () => {
    expect(lecCheck(req({ urgent: true, quote: { status: 'NEEDED' } }))).toMatchObject({ price: 'SKIPPED', ready: true });
    expect(lecCheck(req({ reviewStage: 'COST' })).ready).toBe(false);
  });

  it('filters by readiness and orders urgent, then ready, then the longest waiting', () => {
    const waiting = lecCheck(req({ activeCode: { status: 'NEEDED' } }));
    expect(matchesReadiness(waiting, 'ACTIVE_CODE')).toBe(true);
    expect(matchesReadiness(waiting, 'READY')).toBe(false);
    const list = [req({ id: 'a', activeCode: { status: 'NEEDED' } }), req({ id: 'b' }), req({ id: 'c', urgent: true, activeCode: { status: 'NEEDED' } })];
    expect([...list].sort(lecCheckOrder).map((r) => r.id)).toEqual(['c', 'b', 'a']);
    expect(daysSince('2026-12-01T00:00:00Z', new Date('2026-12-04T12:00:00Z'))).toBe(3);
  });
});

describe('codeGroups', () => {
  it('puts the requisitions of a code with the same problem together', () => {
    const list = [
      req({ id: 'a', code: 'REQ-1', itemCode: 'Q1', quantity: 2, activeCode: { status: 'NEEDED' } }),
      req({ id: 'b', code: 'REQ-2', itemCode: 'Q1', quantity: 3, activeCode: { status: 'REQUESTED', contact: 'Mai' } }),
      req({ id: 'c', code: 'REQ-3', itemCode: 'Q2', activeCode: { status: 'NEEDED' } }),
      req({ id: 'd', code: 'REQ-4', itemCode: 'Q1', activeCode: { status: 'ACTIVE' } }),
      req({ id: 'e', code: 'REQ-5', itemCode: 'Q1', reviewStage: 'LEADER', activeCode: { status: 'NEEDED' } }),
    ];
    const g = codeGroups(list, 'ACTIVE_CODE');
    expect(g.map((x) => [x.itemCode, x.reqs.length])).toEqual([
      ['Q1', 2],
      ['Q2', 1],
    ]);
    expect(g[0]).toMatchObject({ quantity: 5, toRequest: 1, waiting: 1, askedFrom: ['Mai'] });
    expect(codeGroups(list, 'QUOTE')).toEqual([]);
  });
});

describe('priceStep', () => {
  it('walks purchaser, EMS request, mail, then the price in EMS', () => {
    expect(priceStep(undefined)).toBe('DONE');
    expect(priceStep({ status: 'NEEDED' })).toBe('ASSIGN');
    expect(priceStep({ status: 'NEEDED', purchaser: 'Pat' })).toBe('EMS');
    expect(priceStep({ status: 'NEEDED', purchaser: 'Pat', emsRequestedAt: 'x' })).toBe('MAIL');
    expect(priceStep({ status: 'REQUESTED', purchaser: 'Pat', emsRequestedAt: 'x' })).toBe('PRICE');
    expect(priceStep({ status: 'RECEIVED' })).toBe('DONE');
  });

  it('puts the requisition with the purchase team once asked to assign, and with the purchaser once mailed', () => {
    expect(lecCheck(req({ quote: { status: 'NEEDED' } })).holder).toBe('LEC');
    expect(lecCheck(req({ quote: { status: 'NEEDED', assignAskedAt: '2026-12-02T00:00:00Z' } })).holder).toBe('PURCHASER');
    expect(lecCheck(req({ quote: { status: 'NEEDED', purchaser: 'Pat' } })).price).toBe('NEEDED');
    expect(lecCheck(req({ quote: { status: 'REQUESTED', purchaser: 'Pat', emsRequestedAt: 'x' } })).price).toBe('WAITING');
  });
});
