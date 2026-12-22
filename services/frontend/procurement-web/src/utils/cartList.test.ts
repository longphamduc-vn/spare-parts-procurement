import { describe, expect, it } from 'vitest';
import type { PurchasePrepItem } from '../types/replenishment';
import { CART_CHIPS, cartLevelValue, dayAdded, matchesCartChip, sortCart } from './cartList';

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

describe('cart tree levels', () => {
  // Local noon: the same calendar day in every time zone the test may run in.
  const noon = (day: string) => new Date(`${day}T12:00:00`).toISOString();

  it('groups a line by the day it was added, its team name, process, demand type and machine', () => {
    const l = { id: 'a', itemCode: 'A', team: 'T1', addedAt: noon('2026-12-20'), processStep: 'PA', demandType: 'MP' } as PurchasePrepItem;
    const value = (level: Parameters<typeof cartLevelValue>[1]) => cartLevelValue(l, level, (id) => `Team ${id}`);
    expect([value('dayAdded'), value('team'), value('process'), value('demandType'), value('machine')]).toEqual(['2026-12-20', 'Team T1', 'PA', 'MP', '']);
  });

  it('reads the local day of a time', () => {
    expect(dayAdded(noon('2026-01-05'))).toBe('2026-01-05');
    expect(dayAdded('not a time')).toBe('');
  });
});
