import { describe, expect, it } from 'vitest';
import type { ReplenishmentRule } from '../types/replenishment';
import { RULE_CHIPS, matchesChip, sortRules, stockCover, type RuleRow } from './ruleList';

const row = (code: string, o: { due?: number; available?: number; min?: number; owner?: string; team?: string; paused?: boolean } = {}): RuleRow => ({
  rule: { id: `${code}-${o.team ?? 'T1'}`, itemCode: code, team: o.team ?? 'T1', ownerName: o.owner ?? '', minStock: o.min, paused: o.paused } as ReplenishmentRule,
  item: null,
  group: undefined,
  stock: { available: o.available ?? 0, transfer: 0 },
  threshold: o.min === undefined ? null : { min: o.min, target: o.min, share: o.min },
  schedule: o.due === undefined ? null : { nextDueAt: '2026-12-20', daysUntilDue: o.due },
});
const codes = (rows: RuleRow[]) => rows.map((r) => `${r.rule.itemCode}/${r.rule.team}`);

describe('sortRules', () => {
  const rows = [
    row('QB', { due: 15, available: 16, min: 4, owner: 'Vu' }),
    row('QA', { team: 'T2', available: 0, min: 5, owner: 'An' }),
    row('QA', { due: -22, owner: '' }),
    row('QC', { due: -3, available: 1, min: 2, owner: 'Binh' }),
  ];

  it('keeps the default order unsorted: soonest due first, then code and team', () => {
    expect(codes(sortRules(rows, { field: null, direction: 'asc' }))).toEqual(['QA/T1', 'QC/T1', 'QB/T1', 'QA/T2']);
  });

  it('sorts by due and stock cover, most urgent first, rules without a value last both ways', () => {
    expect(codes(sortRules(rows, { field: 'due', direction: 'asc' }))).toEqual(['QA/T1', 'QC/T1', 'QB/T1', 'QA/T2']);
    expect(codes(sortRules(rows, { field: 'due', direction: 'desc' }))).toEqual(['QB/T1', 'QC/T1', 'QA/T1', 'QA/T2']);
    expect(codes(sortRules(rows, { field: 'stock', direction: 'asc' }))).toEqual(['QA/T2', 'QC/T1', 'QB/T1', 'QA/T1']);
  });

  it('sorts by code and owner as text', () => {
    expect(codes(sortRules(rows, { field: 'code', direction: 'desc' }))).toEqual(['QC/T1', 'QB/T1', 'QA/T1', 'QA/T2']);
    expect(codes(sortRules(rows, { field: 'owner', direction: 'asc' }))).toEqual(['QA/T2', 'QC/T1', 'QB/T1', 'QA/T1']);
  });

  it('counts a zero minimum as fully covered and no minimum as no value', () => {
    expect(stockCover(row('Q', { min: 0, available: 0 }))).toBe(Number.POSITIVE_INFINITY);
    expect(stockCover(row('Q'))).toBeNull();
  });
});

describe('matchesChip', () => {
  it('counts overdue and below minimum only for running rules', () => {
    const rows = [
      row('QA', { due: -2 }),
      row('QB', { due: 3, available: 1, min: 2 }),
      row('QC', { due: -5, available: 0, min: 2, paused: true }),
      row('QD', { available: 4, min: 2 }),
    ];
    const count = Object.fromEntries(RULE_CHIPS.map((c) => [c, rows.filter((r) => matchesChip(r, c)).map((r) => r.rule.itemCode).join(',')]));
    expect(count).toEqual({ ALL: 'QA,QB,QC,QD', OVERDUE: 'QA', BELOW_MIN: 'QB', ACTIVE: 'QA,QB,QD', PAUSED: 'QC' });
  });
});
