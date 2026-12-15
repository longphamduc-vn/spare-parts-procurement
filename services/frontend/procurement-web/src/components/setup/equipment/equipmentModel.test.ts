import { describe, expect, it } from 'vitest';
import type { EmNoRecord } from '../../../types/equipment';
import type { LineConfig } from '../../../types/masterData';
import type { TeamConfig } from '../../../types/personnel';
import { EM_NO_COLUMNS } from '../../../utils/masterData';
import { chipCounts, equipmentCsvRows, equipmentRows, equipmentTree, matchesFind } from './equipmentModel';

const team = { id: 'T1', name: 'Assembly Team 1', code: '70001', budgetCode: '70001', budgetName: 'Assembly Team 1' } as TeamConfig;
const em = (n: string, over: Partial<EmNoRecord> = {}): EmNoRecord => ({
  id: `E${n}`, emNo: `HWBMTL21EC010${n}`, factory: 'HW', shop: 'B', groupLine: 'MTL', floor: '2', line: '#201', modelProduct: '',
  process: 'PA', machine: 'CLEAN', unit: 'LOADING', assembly: '', element: '', team: 'T1', ...over,
});
const lines: LineConfig[] = [
  { id: '#202', factoryId: 'HW', processes: ['PB'], active: true },
  { id: '#201', factoryId: 'HW', processes: ['PA', 'PB'], active: true },
];
const processes = [{ code: 'PA', name: 'Assembly', sortOrder: 1, active: true }, { code: 'PB', name: 'Bonding', sortOrder: 2, active: true }];
const rows = equipmentRows(
  [em('1', { modelProduct: 'M2' }), em('2', { budgetCode: 'X9', modelProduct: 'M1' }), em('3', { team: 'GONE', process: 'PC' }), em('4', { line: '#299' })],
  [team],
  [{ area: 'EM_NO', ref: 'HWBMTL21EC0103', message: 'broken' }],
);

describe('equipmentModel', () => {
  it('counts the chips: broken links, own Budget Team, no known team', () => {
    expect(chipCounts(rows)).toEqual({ all: 4, broken: 1, budgetDiffers: 1, noTeam: 1 });
    expect(rows[0].teamName).toBe('Assembly Team 1');
  });

  it('finds by machine, team name and Budget Team', () => {
    expect(matchesFind(rows[0], 'clean')).toBe(true);
    expect(matchesFind(rows[0], 'assembly team')).toBe(true);
    expect(matchesFind(rows[1], 'x9')).toBe(true);
    expect(matchesFind(rows[0], 'm2')).toBe(true);
    expect(matchesFind(rows[0], 'nothing')).toBe(false);
  });

  it('builds Line › Process › EM No, with processes the line does not run and unknown lines last', () => {
    const tree = equipmentTree({ lines, processes, rows, showEmpty: true });
    expect(tree.map((n) => [n.id, n.count])).toEqual([['#201', 3], ['#202', 0], ['#299', 1]]);
    expect(tree[0].processes.map((p) => [p.code, p.onLine, p.rows.length])).toEqual([['PA', true, 2], ['PB', true, 0], ['PC', false, 1]]);
    expect(tree[2].line).toBeUndefined();
    expect(tree[0].models).toEqual(['M1', 'M2']);
  });

  it('drops empty lines and processes when filtered', () => {
    const tree = equipmentTree({ lines, processes, rows: rows.slice(0, 1), showEmpty: false });
    expect(tree.map((n) => n.id)).toEqual(['#201']);
    expect(tree[0].processes.map((p) => p.code)).toEqual(['PA']);
  });

  it('exports in the import columns', () => {
    const csv = equipmentCsvRows(rows.slice(0, 1));
    expect(csv[0]).toEqual([...EM_NO_COLUMNS]);
    expect(csv[1][0]).toBe('HWBMTL21EC0101');
  });
});
