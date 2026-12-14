import { describe, expect, it } from 'vitest';
import { NEXACRO_ITEMS_DB, NexacroItemInfo } from '../data/nexacroItems';
import { CodeFlags, EMPTY_FILTERS, activeInterlocks, filterItems, interlockSeverity, parseCodeList, parseKeyword, sortItems } from './qcodeFilters';

const BASE = NEXACRO_ITEMS_DB['QCAC06726'];
const item = (code: string, o: Partial<NexacroItemInfo> = {}): NexacroItemInfo => ({
  ...BASE,
  item_code: code,
  interlock_stop_po: false,
  interlock_disuse: false,
  interlock_aging: false,
  interlock_transfer: false,
  interlock_wait_repair: false,
  interlock_ci_flag: false,
  interlock_po_opt_target: false,
  interlock_qlty_mgt_target: false,
  unit_price_status_code: 'UP001',
  ...o,
});

const names: Record<string, string> = { B: 'Air hose custom' };
const flags: CodeFlags = { customName: (c) => names[c] };

describe('filterItems', () => {
  const items = [
    item('A', { description: 'Vacuum pad 10mm' }),
    item('B', { description: 'Vacuum pad 20mm' }),
    item('C', { description: 'Air hose', maker: 'OTHER' }),
  ];
  const codes = (keyword: string) => filterItems(items, { keyword }, flags).map((i) => i.item_code);

  it('keeps every looked-up code when there is no keyword', () => {
    expect(filterItems(items, EMPTY_FILTERS, flags)).toHaveLength(3);
    // A saved view state from the old screen (more conditions) still filters by keyword only.
    expect(filterItems(items, { keyword: '', maker: 'NONE' } as typeof EMPTY_FILTERS, flags)).toHaveLength(3);
  });

  it('reads keywords: all words, -exclude and "exact phrase"', () => {
    expect(parseKeyword('vacuum -20mm "air hose"')).toEqual({ include: ['vacuum', 'air hose'], exclude: ['20mm'] });
    expect(codes('vacuum pad')).toEqual(['A', 'B']);
    expect(codes('vacuum -20mm')).toEqual(['A']);
    expect(codes('other')).toEqual(['C']);
  });

  it('searches the custom name as well as catalog fields', () => {
    // B's custom name is "Air hose custom".
    expect(codes('"air hose"')).toEqual(['B', 'C']);
  });
});

describe('sortItems', () => {
  it('sorts by interlock severity so one blocker outranks several warnings', () => {
    const items = [
      item('warns', { interlock_aging: true, interlock_transfer: true, unit_price_status_code: 'UP005' }),
      item('blocked', { interlock_stop_po: true }),
      item('clear'),
    ];
    expect(interlockSeverity(items[1])).toBeGreaterThan(interlockSeverity(items[0]));
    expect(sortItems(items, 'interlocks', 'desc').map((i) => i.item_code)).toEqual([
      'blocked',
      'warns',
      'clear',
    ]);
  });

  it('sorts by description and by lead time', () => {
    const items = [item('A', { description: 'zeta' }), item('B', { description: 'yy' }), item('C', { description: 'beta' })];
    expect(sortItems(items, 'description', 'asc').map((i) => i.item_code)).toEqual(['C', 'B', 'A']);
    const lead: Record<string, number> = { A: 30, C: 7 };
    expect(sortItems(items, 'lead_time', 'asc', (c) => lead[c]).map((i) => i.item_code)).toEqual(['C', 'A', 'B']);
    expect(sortItems(items, null, 'asc').map((i) => i.item_code)).toEqual(['A', 'B', 'C']);
  });
});

describe('parseCodeList', () => {
  it('splits on any separator, upper-cases and removes duplicates', () => {
    expect(parseCodeList('q1, Q2\nq1\tq3;  ')).toEqual(['Q1', 'Q2', 'Q3']);
  });
});

describe('activeInterlocks', () => {
  it('shows No price for every price status but UP001 (only a registered price can be bought)', () => {
    const keys = (o: Partial<NexacroItemInfo>) => activeInterlocks(item('X', o)).map((b) => b.key);
    for (const code of ['UP002', 'UP003', 'UP004', 'UP005', 'UP006', '']) {
      expect(keys({ unit_price_status_code: code, unit_price_flag: 'N' })).toContain('price');
    }
    expect(keys({ unit_price_status_code: 'UP001', unit_price_flag: 'Y' })).not.toContain('price');
  });
});
