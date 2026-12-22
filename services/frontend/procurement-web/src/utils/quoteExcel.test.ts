import { describe, expect, it } from 'vitest';
import type { RequisitionItem } from '../types';
import { QUOTE_EXCEL_HEADERS, buildQuoteExportRows, parseQuoteImport } from './quoteExcel';

const req = (o: Partial<RequisitionItem> = {}): RequisitionItem => ({
  id: '1',
  code: 'REQ-10',
  itemCode: 'QA01',
  title: 'Pressure switch',
  category: '',
  quantity: 4,
  unit: 'EA',
  estimatedPrice: 50,
  currency: 'USD',
  status: 'SUBMITTED',
  purpose: 'QUOTE_ONLY',
  priority: 'MEDIUM',
  department: 'Team 1',
  processStep: 'PE',
  requestedBy: 'alice',
  requestorEmployeeId: 'E1',
  createdAt: '2026-12-01T00:00:00Z',
  ...o,
});

describe('quoteExcel', () => {
  it('exports only quote-only requisitions with Title Case headers', () => {
    const table = buildQuoteExportRows([req(), req({ id: '2', code: 'REQ-11', purpose: 'PURCHASE' })]);
    expect(table[0]).toEqual([...QUOTE_EXCEL_HEADERS]);
    expect(table).toHaveLength(2);
    expect(table[1][0]).toBe('REQ-10');
    expect(table[1][7]).toBe('50');
  });

  it('adds why the price is asked for and by when after the editable columns', () => {
    const [, row] = buildQuoteExportRows([req({ quotePurpose: 'BUDGET', quoteDueDate: '2027-01-31' })]);
    expect(row.slice(10)).toEqual(['BUDGET', '2027-01-31']);
  });

  it('validates imported rows for missing code, duplicate, and invalid price', () => {
    const tsv = [
      QUOTE_EXCEL_HEADERS.join('\t'),
      'REQ-10\tQA01\tDesc\t4\tT1\tPE\tSUBMITTED\t62.5\tUSD\tValid 30d',
      'REQ-10\tQA01\tDesc\t4\tT1\tPE\tSUBMITTED\t60\tUSD\t',
      'REQ-12\tQA02\tDesc\t1\tT1\tPE\tSUBMITTED\t-5\tUSD\t',
      '\tQA03\tDesc\t1\tT1\tPE\tSUBMITTED\t10\tUSD\t',
    ].join('\n');
    const parsed = parseQuoteImport(tsv);
    expect(parsed.map((r) => [r.requisitionCode, r.unitPrice, r.error])).toEqual([
      ['REQ-10', 62.5, undefined],
      ['REQ-10', null, 'DUPLICATE'],
      ['REQ-12', null, 'INVALID_PRICE'],
      ['', null, 'MISSING_CODE'],
    ]);
  });
});
