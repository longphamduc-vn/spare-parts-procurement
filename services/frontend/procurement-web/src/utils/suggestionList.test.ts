import { describe, expect, it } from 'vitest';
import { NEXACRO_ITEMS_DB } from '../data/nexacroItems';
import type { ReplenishmentSuggestion } from '../types/replenishment';
import { matchesFind, sortSuggestions, suggestionsTable, type SuggestionRow } from './suggestionList';

const row = (code: string, o: Partial<ReplenishmentSuggestion> = {}, usd?: number, extra: Partial<SuggestionRow> = {}): SuggestionRow => ({
  s: {
    ruleId: code, team: 'T', otherTeams: [], itemCode: code, purchaseCode: code, triggers: ['PERIODIC'], urgency: 'UPCOMING',
    availableQty: 0, openQty: 0, suggestedQty: 1, estimatedCost: 0, blocked: false, transferQty: 0, inPrepList: false, hasOpenRequisition: false,
    ...o,
  },
  item: { ...NEXACRO_ITEMS_DB['QCAC06726'], item_code: code, description: `Part ${code}` },
  customName: '',
  price: usd === undefined ? null : { usd, source: 'REGISTERED' },
  qty: 2,
  ...extra,
});

const codes = (rows: SuggestionRow[]) => rows.map((r) => r.s.purchaseCode);

describe('sortSuggestions', () => {
  it('unsorted: most urgent first, then the most overdue', () => {
    const rows = [row('A', { urgency: 'UPCOMING' }), row('B', { urgency: 'OVERDUE', daysUntilDue: -2 }), row('C', { urgency: 'OVERDUE', daysUntilDue: -9 })];
    expect(codes(sortSuggestions(rows, { field: null, direction: 'asc' }))).toEqual(['C', 'B', 'A']);
  });

  it('by amount, rows without a price last in both directions', () => {
    const rows = [row('A', {}, 5), row('B'), row('C', {}, 20)];
    expect(codes(sortSuggestions(rows, { field: 'amount', direction: 'desc' }))).toEqual(['C', 'A', 'B']);
    expect(codes(sortSuggestions(rows, { field: 'amount', direction: 'asc' }))).toEqual(['A', 'C', 'B']);
  });
});

describe('matchesFind', () => {
  it('finds by code, custom name or description, case ignored', () => {
    const r = row('QX1', {}, undefined, { customName: 'Vacuum pad' });
    expect(matchesFind(r, 'qx1')).toBe(true);
    expect(matchesFind(r, 'VACUUM')).toBe(true);
    expect(matchesFind(r, 'part qx')).toBe(true);
    expect(matchesFind(r, 'valve')).toBe(false);
  });
});

describe('suggestionsTable', () => {
  it('writes the rows as shown, the rule code only when a substitute is bought', () => {
    const rows = [row('A', { urgency: 'OVERDUE', nextDueAt: '2026-12-01T00:00:00Z', availableQty: 3 }, 1.5), row('B', { itemCode: 'R' })];
    const header = Array.from({ length: 14 }, (_, i) => `h${i}`);
    const out = suggestionsTable(rows, { header, urgency: (u) => `u:${u}`, team: (id) => `team ${id}` });
    expect(out[0]).toEqual(header);
    expect(out[1]).toEqual(['A', '', '', 'Part A', 'team T', '', 'u:OVERDUE', '2026-12-01', 3, 0, 2, out[1][11], 1.5, 3]);
    expect(out[2].slice(0, 2)).toEqual(['B', 'R']);
    expect(out[2].slice(12)).toEqual(['', '']);
  });
});
