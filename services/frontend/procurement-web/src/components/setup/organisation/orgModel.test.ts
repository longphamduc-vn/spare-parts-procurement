import { describe, expect, it } from 'vitest';
import type { OrgImportResult, PartConfig, UnitConfig } from '../../../types/masterData';
import type { TeamConfig } from '../../../types/personnel';
import {
  budgetDiffers, chipCounts, entryRows, filterTree, matchesChip, matchesFind, notInEms, orgCsvRows, orgTreeFromMaster, orgTreeFromPreview,
} from './orgModel';

const team = (over: Partial<TeamConfig>): TeamConfig => ({
  id: 'T1', name: 'Assembly Team 1', code: '70001', leadName: '', leadEmployeeId: '', assignedProcesses: ['BD', 'DB'], assignedLines: [],
  location: '', active: true, department: 'Assembly Technology Team 1', deptCode: 'D1', ...over,
});
const part = (over: Partial<PartConfig>): PartConfig => ({ code: 'P1', name: 'Bonding', team: 'T1', processes: ['BD', 'DB'], active: true, department: 'Bonding Part', ...over });
const unit = (over: Partial<UnitConfig>): UnitConfig => ({ code: 'U1', name: 'Bonding A', part: 'P1', processes: ['BD'], active: true, department: 'Bonding Unit A', ...over });

const stored = {
  departments: [{ code: 'D1', name: 'Department of Assembly', kind: 'TECH' as const, active: true }],
  teams: [team({}), team({ id: 'T2', name: 'Purchase Team', code: '70002', deptCode: '', assignedProcesses: [], department: '' })],
  parts: [part({ budgetCode: '70009', emsBudgetCode: '70001' }), part({ code: 'P9', name: 'Orphan', team: 'GONE', department: '' })],
  units: [unit({}), unit({ code: 'U2', name: 'Bonding B', processes: [] })],
};

describe('orgTreeFromMaster', () => {
  const tree = orgTreeFromMaster(stored);

  it('nests Department › Team › Part › Unit and puts entries with an unknown parent at the top', () => {
    expect(tree.map((n) => `${n.kind}:${n.key}`)).toEqual(['department:D1', 'team:T2', 'part:P9']);
    expect(tree[0].children[0].children[0].children.map((u) => u.key)).toEqual(['U1', 'U2']);
  });

  it('lists teams, parts and units with the name of the entry above them', () => {
    const rows = entryRows(tree);
    expect(rows.map((r) => [r.id, r.parent])).toEqual([
      ['team:T1', 'Department of Assembly'],
      ['part:P1', 'Assembly Team 1'],
      ['unit:U1', 'Bonding'],
      ['unit:U2', 'Bonding'],
      ['team:T2', ''],
      ['part:P9', ''],
    ]);
  });

  it('counts the chips: kinds, not in EMS and Budget Team differing from EMS', () => {
    const counts = chipCounts(entryRows(tree));
    expect(counts).toEqual({ all: 6, team: 2, part: 2, unit: 2, notInEms: 2, budgetDiffers: 1 });
  });
});

describe('filters', () => {
  const rows = entryRows(orgTreeFromMaster(stored));
  const p1 = rows.find((r) => r.id === 'part:P1')!.node;

  it('tells a Budget Team that differs from EMS, and an entry without an EMS department', () => {
    expect(budgetDiffers(p1)).toBe(true);
    expect(budgetDiffers({ ...p1, budgetCode: '' })).toBe(false);
    expect(notInEms(rows.find((r) => r.id === 'team:T2')!.node)).toBe(true);
    expect(matchesChip(p1, 'part')).toBe(true);
    expect(matchesChip(p1, 'unit')).toBe(false);
  });

  it('finds by name, code, EMS name and process, without case', () => {
    expect(matchesFind(p1, 'bonding part')).toBe(true);
    expect(matchesFind(p1, 'db')).toBe(true);
    expect(matchesFind(p1, 'molding')).toBe(false);
  });

  it('keeps the entries above a match so the tree keeps its shape', () => {
    const shown = filterTree(orgTreeFromMaster(stored), (n) => n.key === 'U2');
    expect(shown).toHaveLength(1);
    expect(shown[0].children[0].children[0].children.map((u) => u.key)).toEqual(['U2']);
  });
});

describe('orgTreeFromPreview', () => {
  it('builds the tree an import would store, part processes from its units', () => {
    const budget = { budget_code: '', budget_name: '', ems_budget_code: '', ems_budget_name: '' };
    const result = {
      departments: [{ code: 'D1', name: 'Dept', teams: [{ ...budget, code: '70001', id: 'T1', name: 'Team', parts: [
        { ...budget, code: 'P1', name: 'Part', ems_parent: '', units: [{ ...budget, code: 'U1', name: 'Unit', ems_parent: '', processes: ['BD', 'DB'] }] },
      ] }] }],
      teams_without_department: [{ ...budget, code: '70002', id: 'T2', name: 'Support', parts: [] }],
    } as unknown as OrgImportResult;
    const tree = orgTreeFromPreview(result);
    expect(tree.map((n) => n.kind)).toEqual(['department', 'team']);
    expect(tree[0].children[0].children[0].processes).toEqual(['BD', 'DB']);
  });
});

it('exports rows under the given titles', () => {
  const rows = entryRows(orgTreeFromMaster(stored)).slice(0, 2);
  const csv = orgCsvRows(rows, ['K', 'N', 'C', 'P', 'E', 'Pr', 'BC', 'BN', 'EB'], (k) => k.toUpperCase());
  expect(csv[0]).toEqual(['K', 'N', 'C', 'P', 'E', 'Pr', 'BC', 'BN', 'EB']);
  expect(csv[2]).toEqual(['PART', 'Bonding', 'P1', 'Assembly Team 1', 'Bonding Part', 'BD DB', '70009', '', '70001']);
});
