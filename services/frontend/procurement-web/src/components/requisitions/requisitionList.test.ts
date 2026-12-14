import { describe, expect, it } from 'vitest';
import type { RequisitionItem } from '../../types';
import { sortRequisitions } from './requisitionList';

const req = (code: string, itemCode: string, quantity: number, estimatedPrice: number, approvedQuantity?: number) =>
  ({ id: code, code, itemCode, quantity, estimatedPrice, approvedQuantity }) as RequisitionItem;

describe('sortRequisitions', () => {
  const list = [req('REQ-2', 'QB', 5, 10), req('REQ-1', 'QC', 2, 100), req('REQ-3', 'QA', 9, 1, 1)];
  const ids = (r: RequisitionItem[]) => r.map((x) => x.id);

  it('keeps the tab order when unsorted', () => {
    expect(ids(sortRequisitions(list, { field: null, direction: 'asc' }))).toEqual(['REQ-2', 'REQ-1', 'REQ-3']);
  });

  it('sorts by code, Q-Code, the approved quantity and the amount', () => {
    expect(ids(sortRequisitions(list, { field: 'code', direction: 'asc' }))).toEqual(['REQ-1', 'REQ-2', 'REQ-3']);
    expect(ids(sortRequisitions(list, { field: 'item', direction: 'desc' }))).toEqual(['REQ-1', 'REQ-2', 'REQ-3']);
    // REQ-3 asked for 9 but 1 is approved: the approved quantity counts.
    expect(ids(sortRequisitions(list, { field: 'qty', direction: 'desc' }))).toEqual(['REQ-2', 'REQ-1', 'REQ-3']);
    expect(ids(sortRequisitions(list, { field: 'amount', direction: 'desc' }))).toEqual(['REQ-1', 'REQ-2', 'REQ-3']);
  });
});
