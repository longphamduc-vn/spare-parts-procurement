import { describe, expect, it, vi } from 'vitest';
import { lookupQCode } from '../data/nexacroItems';
import type { RequisitionItem } from '../types';
import { CHECK_BATCH, ItemLoader, codesInUse } from './itemRegistry';

describe('codesInUse', () => {
  it('collects item codes once, without requisition numbers', () => {
    const codes = codesInUse({
      requisitions: [{ code: 'REQ-2026-001', itemCode: 'qzz00001', substituteCode: 'QZZ00002' } as RequisitionItem],
      rules: [{ itemCode: 'QZZ00001' } as never],
      groups: [{ codes: ['QZZ00003', ' '] } as never],
    });
    expect(codes).toEqual(['QZZ00001', 'QZZ00002', 'QZZ00003']);
  });
});

describe('ItemLoader', () => {
  it('reads unknown codes once, in batches, and registers them', async () => {
    const check = vi.fn(async (codes: string[]) => ({
      items: codes.map((c) => ({ item: c, item_desc: `Item ${c}`, catalog_group: '', category_code: '', maker: 'M', model: '', inventory_item_id: '', updated_at: '' })),
      not_found: [],
    }));
    const loader = new ItemLoader(check as never);
    const codes = Array.from({ length: CHECK_BATCH + 3 }, (_, i) => `QZY${String(i).padStart(5, '0')}`);
    // A code the app already knows is not asked for (registered by the test setup).
    const known = 'QCAC06726';
    expect(lookupQCode(known)).not.toBeNull();
    await loader.load([...codes, known]);
    expect(check.mock.calls.map((c) => c[0].length)).toEqual([CHECK_BATCH, 3]);
    expect(lookupQCode('qzy00001')?.description).toBe('Item QZY00001');
    await loader.load(codes);
    expect(check).toHaveBeenCalledTimes(2);
  });

  it('asks again after a failure', async () => {
    const check = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue({ items: [], not_found: ['QZX00001'] });
    const loader = new ItemLoader(check);
    await expect(loader.load(['QZX00001'])).rejects.toThrow('down');
    await loader.load(['QZX00001']);
    expect(check).toHaveBeenCalledTimes(2);
  });
});
