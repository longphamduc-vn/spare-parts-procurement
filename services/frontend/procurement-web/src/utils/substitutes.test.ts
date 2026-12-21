import { describe, expect, it } from 'vitest';
import { NEXACRO_ITEMS_DB, NexacroItemInfo, effectiveStatus } from '../data/nexacroItems';
import type { SubstituteGroup } from '../types/replenishment';
import { exportGroupsTable, findGroupConflicts, pickPurchaseCode, pooledStock, previewSubstituteImport, proposeGroupsFromEms, substituteOptions, substitutesFor } from './substitutes';

const BASE = NEXACRO_ITEMS_DB['QCAC06726'];
const item = (code: string, o: Partial<NexacroItemInfo> = {}): NexacroItemInfo => ({
  ...BASE,
  item_code: code,
  available_qty: 1,
  transfer_qty: 0,
  unit_price_sp: 10,
  interlock_stop_po: false,
  interlock_disuse: false,
  ci_code: '',
  eol_replacement_code: '',
  duplicate_code: '',
  ...o,
});
const group = (o: Partial<SubstituteGroup> = {}): SubstituteGroup => ({
  id: 'g1', name: 'G1', direction: 'TWO_WAY', primaryCode: 'A', codes: ['A', 'B', 'C'],
  createdBy: 'x', updatedAt: '', ...o,
});

describe('substitutesFor', () => {
  it('returns every other member in a two-way group', () => {
    expect(substitutesFor('B', group())).toEqual(['A', 'C']);
  });

  it('lets only the primary stand in for members of a one-way group', () => {
    const g = group({ direction: 'ONE_WAY', primaryCode: 'A' });
    expect(substitutesFor('B', g)).toEqual(['A']);
    expect(substitutesFor('A', g)).toEqual([]);
  });

  it('returns nothing for codes outside the group', () => {
    expect(substitutesFor('Z', group())).toEqual([]);
    expect(substitutesFor('A', undefined)).toEqual([]);
  });
});

describe('pooledStock', () => {
  it('sums available and transfer stock over the code and its substitutes', () => {
    const db: Record<string, NexacroItemInfo> = {
      A: item('A', { available_qty: 2, transfer_qty: 1 }),
      B: item('B', { available_qty: 3 }),
      C: item('C', { available_qty: 4, transfer_qty: 5 }),
    };
    expect(pooledStock('A', group(), (c) => db[c] ?? null)).toEqual({ available: 9, transfer: 6 });
  });
});

describe('pickPurchaseCode', () => {
  it('prefers the primary, then the cheapest purchasable substitute', () => {
    const db: Record<string, NexacroItemInfo> = {
      A: item('A', { interlock_stop_po: true }),
      B: item('B', { unit_price_sp: 30 }),
      C: item('C', { unit_price_sp: 20 }),
    };
    const lookup = (c: string) => db[c] ?? null;
    expect(pickPurchaseCode('B', group(), lookup)).toBe('C');
    db.A = item('A');
    expect(pickPurchaseCode('B', group(), lookup)).toBe('A');
  });

  it('falls back to the requested code when everything is blocked', () => {
    const lookup = (c: string) => item(c, { interlock_disuse: true });
    expect(pickPurchaseCode('B', group(), lookup)).toBe('B');
  });
});

describe('findGroupConflicts', () => {
  it('reports codes held by another group but ignores the group being edited', () => {
    const groups = [group(), group({ id: 'g2', name: 'G2', codes: ['D'] })];
    expect(findGroupConflicts(['B', 'D', 'E'], groups, 'g2')).toEqual([{ code: 'B', otherGroupName: 'G1' }]);
  });
});

describe('proposeGroupsFromEms', () => {
  it('merges linked codes and makes EOL links one-way with the replacement as primary', () => {
    const items = [
      item('A', { ci_code: 'B' }),
      item('B'),
      item('C', { duplicate_code: 'A' }),
      item('X', { eol_replacement_code: 'Y' }),
      item('Y'),
      item('Z', { ci_code: 'UNKNOWN' }),
    ];
    const proposals = proposeGroupsFromEms(items, []);
    expect(proposals).toHaveLength(2);
    expect(proposals).toContainEqual(expect.objectContaining({ codes: ['A', 'B', 'C'], direction: 'TWO_WAY' }));
    expect(proposals).toContainEqual(
      expect.objectContaining({ codes: ['X', 'Y'], direction: 'ONE_WAY', primaryCode: 'Y' }),
    );
  });

  it('skips sets that touch an existing group', () => {
    const items = [item('A', { ci_code: 'B' }), item('B')];
    expect(proposeGroupsFromEms(items, [group({ codes: ['B'] })])).toEqual([]);
  });
});

describe('substitute options (codes that can be bought instead)', () => {
  it('lists EMS CI / EOL / duplicate codes, then group members, once each, with blocked codes marked', () => {
    const catalog: Record<string, NexacroItemInfo> = {
      QCI: item('QCI'),
      QEOL: item('QEOL', { interlock_stop_po: true }),
      QG1: item('QG1'),
    };
    const lookup = (c: string) => catalog[c] ?? null;
    const base = item('QA', { ci_code: 'QCI', eol_replacement_code: 'QEOL', duplicate_code: 'qci' });
    const opts = substituteOptions(base, group({ codes: ['QA', 'QG1', 'QCI', 'QNONE'], direction: 'TWO_WAY', primaryCode: 'QA' }), lookup);
    expect(opts.map((o) => [o.code, o.relation, o.blocked])).toEqual([
      ['QCI', 'CI', false],
      ['QEOL', 'EOL', true],
      ['QG1', 'GROUP', false],
      ['QNONE', 'GROUP', true],
    ]);
  });

  it('shows the EMS status with interlocks applied', () => {
    expect(effectiveStatus({ status: 'Active', interlock_stop_po: true, interlock_disuse: false })).toBe('Stop PO');
    expect(effectiveStatus({ status: 'Active', interlock_stop_po: false, interlock_disuse: true })).toBe('Disuse');
    expect(effectiveStatus({ status: 'StopPO', interlock_stop_po: false, interlock_disuse: false })).toBe('Stop PO');
    expect(effectiveStatus({ status: 'Active', interlock_stop_po: false, interlock_disuse: false })).toBe('Active');
  });
});

describe('substitute list import (LEC)', () => {
  const known = new Set(['A', 'B', 'C', 'D', 'E', 'F']);
  const lookup = (c: string) => (known.has(c) ? item(c) : null);
  const groups = [group({ codes: ['A', 'B'], primaryCode: 'A' })];

  it('reads one row per group: the first code is the primary; a shared code extends that group', () => {
    const out = previewSubstituteImport([['code 1', 'code 2'], ['d', 'E'], ['B', 'C']], { lookup, groups });
    expect(out.map((g) => [g.line, g.name, g.status, g.codes, g.primaryCode])).toEqual([
      [2, 'LEC-D', 'NEW', ['D', 'E'], 'D'],
      [3, 'G1', 'UPDATE', ['A', 'B', 'C'], 'A'],
    ]);
    expect(out[1].targetId).toBe('g1');
  });

  it('reads the template: a primary code and its substitutes per row, no group name', () => {
    const rows = [['Primary Q-Code', 'Substitute Q-Codes', 'Direction', 'Note'], ['d', 'E; F', 'ONE_WAY', 'new'], ['C', 'B', '', ''], ['', '', '', '']];
    const out = previewSubstituteImport(rows, { lookup, groups });
    expect(out.map((g) => [g.line, g.name, g.status, g.codes, g.primaryCode, g.direction])).toEqual([
      [2, 'LEC-D', 'NEW', ['D', 'E', 'F'], 'D', 'ONE_WAY'],
      [3, 'G1', 'UPDATE', ['A', 'B', 'C'], 'C', 'TWO_WAY'],
    ]);
    expect(previewSubstituteImport([rows[0], ['A', '', '', '']], { lookup, groups: [] })[0].errors).toContain('A group needs at least two codes');
  });

  it('reads one row per code with a group column, primary and direction', () => {
    const rows = [
      ['substitute_group', 'item_code', 'primary', 'direction'],
      ['EOL-X', 'D', '', 'ONE_WAY'],
      ['EOL-X', 'E', 'Y', ''],
    ];
    expect(previewSubstituteImport(rows, { lookup, groups })[0]).toMatchObject({ name: 'EOL-X', codes: ['D', 'E'], primaryCode: 'E', direction: 'ONE_WAY', status: 'NEW' });
  });

  it('refuses unknown codes, codes in two groups and single-code groups', () => {
    const two = [group({ id: 'g2', name: 'G2', codes: ['C', 'D'], primaryCode: 'C' }), ...groups];
    const out = previewSubstituteImport([['A', 'C'], ['E', 'ZZZ'], ['F'], ['E', 'F']], { lookup, groups: two });
    expect(out.map((g) => g.status)).toEqual(['ERROR', 'ERROR', 'ERROR', 'ERROR']);
    expect(out[0].errors[0]).toMatch(/already in group/);
    expect(out[1].errors).toContain('Not in catalog: ZZZ');
    expect(out[2].errors).toContain('A group needs at least two codes');
    expect(out[3].errors).toContain('E is also in the group on line 2');
  });

  it('reads back its own error file: the errors column is not a code', () => {
    const out = previewSubstituteImport([['Q-Code 1', 'Q-Code 2', 'errors'], ['A', 'B', 'Not in catalog: B']], { lookup, groups: [] });
    expect(out[0].codes).toEqual(['A', 'B']);
    expect(out[0].lines).toEqual([2]);
  });
});

describe('exportGroupsTable', () => {
  it('writes one row per group in the import template and reads back into the same group', () => {
    const group: SubstituteGroup = { id: 'g1', name: 'HOSE', direction: 'ONE_WAY', primaryCode: 'QB', codes: ['QA', 'QB', 'QC'], note: 'QA ok', createdBy: 'x', updatedAt: '' };
    const table = exportGroupsTable([group]);
    expect(table).toEqual([
      ['Primary Q-Code', 'Substitute Q-Codes', 'Direction', 'Note'],
      ['QB', 'QA, QC', 'ONE_WAY', 'QA ok'],
    ]);
    const known = (code: string) => (['QA', 'QB', 'QC'].includes(code) ? item(code) : null);
    const [fresh] = previewSubstituteImport(table, { lookup: known, groups: [] });
    expect([fresh.line, fresh.name, fresh.codes, fresh.primaryCode, fresh.direction, fresh.note, fresh.status]).toEqual([2, 'LEC-QB', ['QB', 'QA', 'QC'], 'QB', 'ONE_WAY', 'QA ok', 'NEW']);
    const [again] = previewSubstituteImport(table, { lookup: known, groups: [group] });
    expect([again.name, again.status, again.targetId]).toEqual(['HOSE', 'UPDATE', 'g1']);
  });
});
