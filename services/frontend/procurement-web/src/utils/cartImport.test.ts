import { describe, expect, it } from 'vitest';
import type { NexacroItemInfo } from '../data/nexacroItems';
import { cartTemplate, parseDay, previewCartImport, type CartImportContext } from './cartImport';

const known = new Set(['QC-S0001', 'QC-S0002']);
const ctx: CartImportContext = {
  kind: 'PURCHASE',
  lookup: (code) => (known.has(code) ? ({ item_code: code } as NexacroItemInfo) : null),
  processes: ['PA', 'PB'],
  demandTypes: ['MP'],
};

describe('cart import', () => {
  it('has one template per tab, with Q-Code and quantity first', () => {
    expect(cartTemplate('PURCHASE')[0].slice(0, 3)).toEqual(['Q-Code', 'Quantity', 'Process']);
    expect(cartTemplate('QUOTE_ONLY')[0].slice(0, 4)).toEqual(['Q-Code', 'Quantity', 'Quote purpose', 'Price needed by']);
    expect(cartTemplate('QUOTE_ONLY')[1]).toHaveLength(cartTemplate('QUOTE_ONLY')[0].length);
  });

  it('reads a purchase line by column title, in any order', () => {
    const table = [
      ['quantity', 'Q-Code', 'Need by', 'Lines', 'Process', 'Chemical (Y/N)', 'Standard / Special'],
      ['3', 'qc-s0001', '1/31/2027', '#201; #202', 'pa', 'Yes', 'Special spec order from Equipment maker'],
      ['', '', '', '', '', '', ''],
    ];
    const { missing, rows } = previewCartImport(table, ctx);
    expect(missing).toEqual([]);
    expect(rows).toHaveLength(1);
    expect(rows[0].entry).toMatchObject({
      itemCode: 'QC-S0001',
      quantity: 3,
      fields: { purpose: 'PURCHASE', neededBy: '2027-01-31', machineLines: ['#201', '#202'], processStep: 'PA', quoteSpec: { chemical: 'Y', specOrder: 'SPECIAL' } },
    });
  });

  it('refuses what it cannot read and says what to fix', () => {
    const table = [
      ['Q-Code', 'Quantity', 'Quote purpose', 'Price needed by', 'Chemical (Y/N)'],
      ['QC-S0009', '0', 'SOON', '31.01.2027', 'maybe'],
      ['QC-S0002', '1', 'budget', '2027-02-29', ''],
    ];
    const rows = previewCartImport(table, { ...ctx, kind: 'QUOTE_ONLY' }).rows;
    expect(rows[0].issues.map((i) => i.key)).toEqual([
      'cartImport.error.unknownCode', 'cartImport.error.qty', 'cartImport.error.unknownValue', 'cartImport.error.date', 'cartImport.error.unknownValue',
    ]);
    expect(rows[0].line).toBe(2);
    expect(rows[1].issues).toEqual([{ key: 'cartImport.error.date', vars: { column: 'Price needed by', value: '2027-02-29' } }]);
  });

  it('reads nothing without the required columns', () => {
    expect(previewCartImport([['Code', 'Qty'], ['QC-S0001', '1']], ctx)).toEqual({ missing: ['Q-Code', 'Quantity'], rows: [] });
  });

  it('takes days as the file reader gives them or as Excel shows them', () => {
    expect(parseDay('2027-01-05')).toBe('2027-01-05');
    expect(parseDay('1/5/2027')).toBe('2027-01-05');
    expect(parseDay('2027-13-01')).toBeNull();
    expect(parseDay('5.1.2027')).toBeNull();
  });
});
