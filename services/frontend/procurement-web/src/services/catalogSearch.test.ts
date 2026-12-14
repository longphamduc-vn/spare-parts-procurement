import { describe, expect, it } from 'vitest';
import { NEXACRO_ITEMS_DB, NexacroItemInfo, lookupQCode } from '../data/nexacroItems';
import { CodeFlags, EMPTY_FILTERS } from '../utils/qcodeFilters';
import { searchCatalogLocal } from './catalogSearch';

const BASE = NEXACRO_ITEMS_DB['QCAC06726'];
const items: NexacroItemInfo[] = Array.from({ length: 250 }, (_, i) => ({
  ...BASE,
  item_code: `Q${String(i).padStart(5, '0')}`,
  unit_price_sp: i,
  maker: i % 2 ? 'ODD' : 'EVEN',
}));
const flags: CodeFlags = { customName: () => undefined };
const search = (o: Partial<Parameters<typeof searchCatalogLocal>[1]> = {}) =>
  searchCatalogLocal(items, { filters: EMPTY_FILTERS, sort: null, page: 0, pageSize: 100, ...o }, flags);

describe('searchCatalogLocal', () => {
  it('returns one page with the total and page count', () => {
    const r = search({ page: 1 });
    expect(r).toMatchObject({ total: 250, page: 1, pageSize: 100, pageCount: 3 });
    expect(r.items.map((i) => i.item_code)).toEqual(items.slice(100, 200).map((i) => i.item_code));
    expect(r.matching).toHaveLength(250);
  });

  it('filters and sorts before paging, and clamps a page past the end', () => {
    const r = search({ filters: { keyword: 'odd' }, sort: { field: 'unit_price_sp', direction: 'desc' }, page: 9 });
    expect(r).toMatchObject({ total: 125, page: 1, pageCount: 2 });
    expect(r.items[0].unit_price_sp).toBe(49);
    expect(search({ filters: { keyword: 'none-such' } })).toMatchObject({ total: 0, page: 0, pageCount: 1, items: [] });
  });
});

describe('lookupQCode', () => {
  it('finds a code whatever its case and returns null for unknown codes', () => {
    expect(lookupQCode(' qcac06726 ')?.item_code).toBe('QCAC06726');
    expect(lookupQCode('NOPE-404')).toBeNull();
  });
});
