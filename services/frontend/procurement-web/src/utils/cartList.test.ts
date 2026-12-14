import { describe, expect, it } from 'vitest';
import type { PurchasePrepItem } from '../types/replenishment';
import { CART_CHIPS, matchesCartChip, sortCart } from './cartList';

const line = (itemCode: string, demandType?: string) => ({ id: itemCode, itemCode, demandType }) as PurchasePrepItem;

describe('cart list', () => {
  it('files each check result under one chip', () => {
    const chipsOf = (level: 'BLOCK' | 'WARN' | 'OK') => CART_CHIPS.filter((c) => matchesCartChip(level, c));
    expect(chipsOf('BLOCK')).toEqual(['ALL', 'MISSING']);
    expect(chipsOf('WARN')).toEqual(['ALL', 'WARN']);
    expect(chipsOf('OK')).toEqual(['ALL', 'READY']);
  });

  it('sorts by reason with lines still to fill in last, and keeps the order unsorted', () => {
    const lines = [line('QC', 'MP'), line('QA'), line('QB', 'BM')];
    const ids = (r: PurchasePrepItem[]) => r.map((l) => l.id);
    expect(ids(sortCart(lines, { field: null, direction: 'asc' }))).toEqual(['QC', 'QA', 'QB']);
    expect(ids(sortCart(lines, { field: 'reason', direction: 'asc' }))).toEqual(['QB', 'QC', 'QA']);
    expect(ids(sortCart(lines, { field: 'reason', direction: 'desc' }))).toEqual(['QC', 'QB', 'QA']);
    expect(ids(sortCart(lines, { field: 'code', direction: 'asc' }))).toEqual(['QA', 'QB', 'QC']);
  });
});
