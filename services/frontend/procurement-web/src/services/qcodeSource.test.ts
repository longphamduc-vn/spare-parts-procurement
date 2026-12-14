import { describe, expect, it } from 'vitest';
import type { CatalogItem, ItemStatus } from './itemsApi';
import {
  effectiveBlock,
  formatUsd,
  isStopPoReactivated,
  refreshProgressPct,
  sitePriceRows,
  toItemInfo,
} from './qcodeSource';

function makeStatus(overrides: Partial<ItemStatus> = {}): ItemStatus {
  return {
    item: 'Q0001',
    stop_po: false,
    disuse: false,
    aging: false,
    unit_price_status_code: 'UP001',
    unit_price_flag: 'N',
    transfer: false,
    transfer_qty: 0,
    wait_repair: false,
    wait_repair_qty: 0,
    po_opt_target: false,
    item_status_code: 'Active',
    checked_at: null,
    ref_price: 10,
    onhand_qty: 5,
    allocated_qty: 1,
    available_qty: 4,
    uom: 'EA',
    fdm_url: '',
    hold_reason: '',
    stop_po_reason: '',
    price_reg_status: '',
    unit_price_po: 12.3,
    alternate_item: '',
    min_order_qty: 2,
    buy_item_type: 'LOCAL',
    vendor_name: 'ACME',
    request_qty: null,
    po_standby_qty: null,
    po_remained_qty: null,
    detail_checked_at: null,
    status_changed_at: null,
    last_error: '',
    red_flag: false,
    ref_price_repair: null,
    ref_price_reuse: null,
    stock_transfer_qty: null,
    stock_repair_request_qty: null,
    stock_wait_repair_qty: null,
    stock_checked_at: null,
    quality_mgt_target: false,
    stop_po_desc: '',
    stop_po_requestor: '',
    stop_po_implemented_at: '',
    unit_price_po_exact: null,
    price_by_site: {},
    lowest_unit_price: null,
    lowest_unit_price_org: '',
    unit_price_gap_pct: null,
    price_checked_at: null,
    lead_time_days: null,
    target_checked_at: null,
    can_purchase: true,
    block_reasons: [],
    ...overrides,
  };
}

describe('toItemInfo', () => {
  it('maps new ItemStatus fields including quality_mgt_target, lead_time_days, and exact PO price', () => {
    const catalog: CatalogItem = {
      item: 'Q0001',
      item_desc: 'Valve',
      catalog_group: 'CG1',
      category_code: 'CAT1',
      maker: 'MAKER-03',
      model: 'M1',
      inventory_item_id: '100',
      updated_at: '2026-01-01T00:00:00Z',
    };
    const st = makeStatus({
      quality_mgt_target: true,
      lead_time_days: 14,
      unit_price_po_exact: 12.345,
      stock_transfer_qty: 7,
      stock_wait_repair_qty: 3,
      stop_po_reason: 'Unused code',
    });

    const info = toItemInfo(catalog, st);
    expect(info.interlock_qlty_mgt_target).toBe(true);
    expect(info.lead_time_days).toBe(14);
    expect(info.unit_price_po).toBe(12.3);
    expect(info.transfer_qty).toBe(7);
    expect(info.wait_repair_qty).toBe(3);
    expect(info.stop_po_detail_reason).toBe('Unused code');
    expect(info.eol_replacement_code).toBeUndefined();
  });
});

describe('formatUsd', () => {
  it('formats numbers as USD and returns em-dash for nullish/NaN', () => {
    expect(formatUsd(null)).toBe('—');
    expect(formatUsd(undefined)).toBe('—');
    expect(formatUsd(Number.NaN)).toBe('—');
    expect(formatUsd(0)).toBe('$0.00');
    expect(formatUsd(1234.5)).toBe('$1,234.50');
  });
});

describe('isStopPoReactivated', () => {
  it('returns true only when stop_po=false, stop_po_reason is empty, and stop_po_requestor is non-empty', () => {
    expect(isStopPoReactivated(null)).toBe(false);
    expect(isStopPoReactivated(makeStatus({ stop_po: false, stop_po_reason: '', stop_po_requestor: 'alice' }))).toBe(true);
    expect(isStopPoReactivated(makeStatus({ stop_po: true, stop_po_reason: '', stop_po_requestor: 'alice' }))).toBe(false);
    expect(isStopPoReactivated(makeStatus({ stop_po: false, stop_po_reason: 'old', stop_po_requestor: 'alice' }))).toBe(false);
    expect(isStopPoReactivated(makeStatus({ stop_po: false, stop_po_reason: '', stop_po_requestor: '' }))).toBe(false);
  });
});

describe('sitePriceRows', () => {
  it('marks own site S05 and lowest price site', () => {
    const st = makeStatus({
      price_by_site: { S05: 532.4, S01: 120.5, S03: 300 },
      own_site: 'S05',
      lowest_unit_price_org: 'S01',
    });
    expect(sitePriceRows(st)).toEqual([
      { org: 'S01', usd: 120.5, isOwn: false, isLowest: true },
      { org: 'S03', usd: 300, isOwn: false, isLowest: false },
      { org: 'S05', usd: 532.4, isOwn: true, isLowest: false },
    ]);
  });

  it('returns empty array when price_by_site is empty', () => {
    expect(sitePriceRows(makeStatus({ price_by_site: {} }))).toEqual([]);
  });
});

describe('effectiveBlock', () => {
  it('prefers API can_purchase and block_reasons when present', () => {
    const st = makeStatus({ can_purchase: false, block_reasons: ['STOP_PO', 'DISUSE'] });
    expect(effectiveBlock(st)).toEqual({ canPurchase: false, reasons: ['STOP_PO', 'DISUSE'] });
  });

  it('returns canPurchase=true and empty reasons when status is null', () => {
    expect(effectiveBlock(null)).toEqual({ canPurchase: true, reasons: [] });
  });
});

describe('refreshProgressPct', () => {
  const job = { total: 10, done: 0, failed: 0, skipped: 0 };
  it('moves by step during the batch steps, even with no finished code', () => {
    expect(refreshProgressPct({ ...job, phase: 'stock' })).toBe(0);
    expect(refreshProgressPct({ ...job, phase: 'price' })).toBe(30);
    expect(refreshProgressPct({ ...job, phase: 'target' })).toBe(45);
  });
  it('fills the last 40 % by finished codes in the item-detail step', () => {
    expect(refreshProgressPct({ ...job, phase: 'detail', done: 5 })).toBe(80);
    expect(refreshProgressPct({ ...job, phase: 'detail', done: 9, failed: 1 })).toBe(100);
  });
  it('falls back to finished codes when the API sends no phase', () => {
    expect(refreshProgressPct({ ...job, done: 3, skipped: 2 })).toBe(50);
    expect(refreshProgressPct({ ...job, total: 0 })).toBe(0);
  });
});
