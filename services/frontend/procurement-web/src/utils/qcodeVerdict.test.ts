import { describe, expect, it } from 'vitest';
import type { NexacroItemInfo } from '../data/nexacroItems';
import type { ItemStatus } from '../services/itemsApi';
import { detailFreshness, verdictFromItem, verdictFromStatus } from './qcodeVerdict';

const NOW = new Date('2026-12-08T10:00:00Z');

function st(overrides: Partial<ItemStatus> = {}): ItemStatus {
  return {
    stop_po: false,
    stop_po_reason: '',
    disuse: false,
    aging: false,
    transfer: false,
    wait_repair: false,
    po_opt_target: false,
    quality_mgt_target: false,
    red_flag: false,
    unit_price_status_code: 'UP001',
    unit_price_flag: 'N',
    checked_at: '2026-12-08T08:00:00Z',
    step_errors: {},
    ...overrides,
  } as ItemStatus;
}

describe('verdictFromStatus', () => {
  it('is UNCHECKED without a status or a check time', () => {
    expect(verdictFromStatus(null, NOW).verdict).toBe('UNCHECKED');
    expect(verdictFromStatus(st({ checked_at: null }), NOW).verdict).toBe('UNCHECKED');
  });

  it('is OK (Purchase) only for UP001 with stop_po=false and no warnings', () => {
    expect(verdictFromStatus(st(), NOW)).toEqual({ verdict: 'OK', reasons: [] });
    // red_flag is ignored
    expect(verdictFromStatus(st({ red_flag: true }), NOW)).toEqual({ verdict: 'OK', reasons: [] });
  });

  it('blocks Stop PO when reason is not "Unused code for 2 years"', () => {
    expect(verdictFromStatus(st({ stop_po: true, stop_po_reason: 'Stop Production' }), NOW)).toEqual({
      verdict: 'BLOCKED',
      reasons: ['STOP_PO'],
    });
    expect(verdictFromStatus(st({ stop_po: true, stop_po_reason: '' }), NOW).verdict).toBe('BLOCKED');
  });

  it('warns (does not block) for Stop PO "Unused code for 2 years" and UP002-UP005', () => {
    expect(
      verdictFromStatus(st({ stop_po: true, stop_po_reason: 'Unused code for 2 years' }), NOW),
    ).toEqual({ verdict: 'WARNING', reasons: ['STOP_PO_UNUSED'] });
    expect(verdictFromStatus(st({ unit_price_status_code: 'UP005' }), NOW)).toEqual({
      verdict: 'WARNING',
      reasons: ['NO_PRICE'],
    });
    expect(verdictFromStatus(st({ unit_price_status_code: '', unit_price_flag: 'Y' }), NOW)).toEqual({
      verdict: 'WARNING',
      reasons: ['NO_PRICE'],
    });
    expect(verdictFromStatus(st({ unit_price_status_code: 'UP002' }), NOW)).toEqual({
      verdict: 'WARNING',
      reasons: ['UP002'],
    });
    expect(verdictFromStatus(st({ unit_price_status_code: 'UP003' }), NOW)).toEqual({
      verdict: 'WARNING',
      reasons: ['UP003'],
    });
    expect(verdictFromStatus(st({ unit_price_status_code: 'UP004' }), NOW)).toEqual({
      verdict: 'WARNING',
      reasons: ['UP004'],
    });
    // Only UP001 has a price: None RFQ and a blank status are no price too.
    expect(verdictFromStatus(st({ unit_price_status_code: 'UP006' }), NOW).reasons).toEqual(['NO_PRICE']);
    expect(verdictFromStatus(st({ unit_price_status_code: '' }), NOW).reasons).toEqual(['NO_PRICE']);
  });

  it('warns for aging, transfer, wait_repair, po_opt_target, quality_mgt_target, disuse, step_errors, stale', () => {
    expect(verdictFromStatus(st({ aging: true }), NOW).reasons).toEqual(['AGING']);
    expect(verdictFromStatus(st({ transfer: true }), NOW).reasons).toEqual(['TRANSFER']);
    expect(verdictFromStatus(st({ wait_repair: true }), NOW).reasons).toEqual(['WAIT_REPAIR']);
    expect(verdictFromStatus(st({ po_opt_target: true }), NOW).reasons).toEqual(['PO_OPT_TARGET']);
    expect(verdictFromStatus(st({ quality_mgt_target: true }), NOW).reasons).toEqual(['QUALITY_MGT_TARGET']);
    expect(verdictFromStatus(st({ disuse: true }), NOW).reasons).toEqual(['DISUSE']);
    expect(verdictFromStatus(st({ step_errors: { price: 'price-by-site failed' } }), NOW).reasons).toEqual(['STEP_ERROR']);
    expect(verdictFromStatus(st({ checked_at: '2026-11-20T00:00:00Z' }), NOW).reasons).toEqual(['STALE']);
    expect(verdictFromStatus(st({ step_errors: undefined }), NOW).verdict).toBe('OK');
  });
});

describe('verdictFromItem (sample data mode)', () => {
  const item = (o: Partial<NexacroItemInfo>) =>
    ({
      interlock_stop_po: false,
      interlock_disuse: false,
      interlock_aging: false,
      interlock_transfer: false,
      interlock_wait_repair: false,
      interlock_po_opt_target: false,
      interlock_qlty_mgt_target: false,
      unit_price_status_code: 'UP001',
      unit_price_flag: '',
      ...o,
    }) as NexacroItemInfo;

  it('maps sample interlocks to the 3 verdicts', () => {
    expect(verdictFromItem(item({})).verdict).toBe('OK');
    expect(verdictFromItem(item({ interlock_stop_po: true })).verdict).toBe('BLOCKED');
    expect(
      verdictFromItem(item({ interlock_stop_po: true, stop_po_detail_reason: 'Unused code for 2 years' })).verdict,
    ).toBe('WARNING');
    expect(verdictFromItem(item({ unit_price_status_code: 'UP005' })).verdict).toBe('WARNING');
    expect(verdictFromItem(item({ interlock_aging: true })).verdict).toBe('WARNING');
  });
});

describe('detailFreshness', () => {
  it('tells never viewed, fresh and old item-detail detail apart', () => {
    expect(detailFreshness(null, NOW)).toBe('NONE');
    expect(detailFreshness('2026-12-01T00:00:00Z', NOW)).toBe('FRESH');
    expect(detailFreshness('2026-10-01T00:00:00Z', NOW)).toBe('STALE');
  });
});
