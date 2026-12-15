import { describe, expect, it } from 'vitest';
import type { EmNoRecord } from '../types/equipment';
import type { TeamConfig } from '../types/personnel';
import {
  ANY_PROCESS,
  DEFAULT_PROCESSES,
  EM_NO_COLUMNS,
  emNoCsvRow,
  equipmentOptions,
  linkProblems,
  matchingEquipment,
  MasterData,
  emNoOptions,
  indexEmNos,
  linkIssues,
  masterIntegrity,
  masterUsage,
  previewEmNoImport,
  teamLines,
  teamProcesses,
  validateEmNo,
} from './masterData';

const team = (id: string, processes: string[], lines: string[]): TeamConfig => ({
  id,
  name: `Team ${id}`,
  code: id,
  leadName: '',
  leadEmployeeId: '',
  assignedProcesses: processes,
  assignedLines: lines,
  location: '',
  active: true,
});

const em = (emNo: string, line: string, process: string, machine = 'CLEAN'): EmNoRecord => ({
  id: `id-${emNo}`,
  emNo,
  factory: 'FA',
  shop: 'B',
  groupLine: 'MTL',
  floor: line.charAt(1),
  line,
  process,
  machine,
  unit: 'LOADING',
  assembly: 'STAGE',
  element: '',
  team: 'A',
});

const master: MasterData = {
  processes: [...DEFAULT_PROCESSES, { code: 'OLD', name: 'Retired', sortOrder: 9, active: false }],
  lines: [
    { id: '#201', factoryId: 'FA', processes: ['PA', 'PB'], active: true },
    { id: '#202', factoryId: 'FA', processes: ['PE'], active: true },
    { id: '#203', factoryId: 'FA', processes: ['PA'], active: false },
  ],
  teams: [team('A', ['PA', 'PB'], ['#201', '#203']), team('B', [], [])],
  emNos: [em('FABMTL21101101', '#201', 'PA'), em('FABMTL21101102', '#201', 'PB'), em('FABMTL22000001', '#202', 'PE')],
};
const index = indexEmNos(master.emNos);

describe('linked options', () => {
  it('limits processes and lines to the team, skipping inactive ones', () => {
    expect(teamProcesses(master, 'A').map((p) => p.code)).toEqual(['PA', 'PB']);
    // A team without assignments sees every active process.
    expect(teamProcesses(master, 'B').map((p) => p.code)).toEqual(['PA', 'PB', 'PC', 'PD', 'PE', 'PF']);
    expect(teamLines(master, 'A').map((l) => l.id)).toEqual(['#201']);
    expect(teamLines(master, undefined, 'PE').map((l) => l.id)).toEqual(['#202']);
  });

  it('filters EM Nos by process and lines', () => {
    expect(emNoOptions(master.emNos, { process: 'PA' }).map((r) => r.emNo)).toEqual(['FABMTL21101101']);
    expect(emNoOptions(master.emNos, { lines: ['#201'] })).toHaveLength(2);
    expect(emNoOptions(master.emNos, {})).toHaveLength(3);
  });
});

describe('linkIssues', () => {
  it('accepts a purchase line that follows the links', () => {
    expect(linkIssues({ team: 'A', processStep: 'PA', lines: ['#201'], emNo: 'fabmtl21101101' }, master, index)).toEqual([]);
  });

  it('reports every broken link', () => {
    const issues = linkIssues({ team: 'A', processStep: 'PE', lines: ['#202', '#999'], emNo: 'FABMTL21101101' }, master, index);
    expect(issues).toEqual([
      'Team A does not handle PE',
      '#202 is not a line of Team A',
      '#999 is not in Settings',
      'EM No FABMTL21101101 is on PA, not PE',
      'EM No FABMTL21101101 is on #201, not a selected line',
    ]);
    expect(linkIssues({ processStep: 'OLD', emNo: 'NOPE' }, master, index)).toEqual([
      'Process OLD is inactive',
      'EM No NOPE is not in the EM No master',
    ]);
  });
});

describe('usage and integrity', () => {
  it('counts what uses each process and line', () => {
    const u = masterUsage(master);
    expect(u.process.get('PA')).toEqual({ lines: 2, teams: 1, emNos: 1 });
    expect(u.line.get('#201')).toEqual({ teams: 1, emNos: 2 });
    expect(u.process.get('PD')).toBeUndefined();
  });

  it('finds references to missing processes and lines', () => {
    const broken: MasterData = {
      ...master,
      lines: [{ id: '#201', factoryId: 'FA', processes: ['PA', 'XX'], active: true }],
      teams: [team('A', ['YY'], ['#900'])],
      emNos: [em('FABMTL21101101', '#201', 'PB'), em('FABMTL21101101', '#777', 'PA')],
    };
    expect(masterIntegrity(broken).map((i) => i.message)).toEqual([
      '#201 runs unknown process XX',
      'Team A handles unknown process YY',
      'Team A has unknown line #900',
      'EM No FABMTL21101101: #201 does not run PB',
      'EM No FABMTL21101101 is listed twice',
      'EM No FABMTL21101101 is on unknown line #777',
    ]);
    expect(masterIntegrity(master)).toEqual([]);
  });
});

describe('EM No records', () => {
  const rec = (emNo: string, process: string, machine = 'CLEAN', teamId = 'A') => ({ emNo, process, machine, team: teamId });

  it('validates the layout, duplicates, links and the team', () => {
    expect(validateEmNo(rec('FABMTL21101199', 'PA'), master, index)).toEqual([]);
    expect(validateEmNo(rec('short', 'PA', '', ''), master, index)).toEqual([
      { code: 'EM_NO_FORMAT' },
      { code: 'MACHINE_REQUIRED' },
      { code: 'TEAM_REQUIRED' },
    ]);
    // The line comes from the code: #202 does not run PA.
    expect(validateEmNo(rec('FABMTL22101199', 'PA', 'X', 'ZZ'), master, index)).toEqual([
      { code: 'PROCESS_NOT_ON_LINE', params: { line: '#202', process: 'PA' } },
      { code: 'TEAM_UNKNOWN', params: { team: 'ZZ' } },
    ]);
    expect(validateEmNo(rec('FABMTL20101199', 'PA'), master, index)).toEqual([{ code: 'EM_NO_LINE_CODE' }]);
    expect(validateEmNo(rec('FABMTL29101199', 'XX'), master, index)).toEqual([
      { code: 'LINE_UNKNOWN', params: { line: '#209' } },
      { code: 'PROCESS_UNKNOWN', params: { process: 'XX' } },
    ]);
    expect(validateEmNo(rec('FABMTL21101101', 'PA'), master, index)).toEqual([{ code: 'DUPLICATE', params: { emNo: 'FABMTL21101101' } }]);
    // Editing the same record is not a duplicate.
    expect(validateEmNo(rec('FABMTL21101101', 'PA'), master, index, 'id-FABMTL21101101')).toEqual([]);
  });

  it('previews an import: the line from the code, the team by id, code or name, existing EM Nos updated', () => {
    const { rows, missingColumns } = previewEmNoImport(
      [
        ['EM No', 'Line', 'Process', 'Machine', 'Unit', 'Team'],
        ['FABMTL21101101', '#999', 'pa', 'NEW MACHINE', '', 'a'],
        ['FABMTL22999999', '', 'PE', 'BONDER', 'HEAD', 'Team B'],
        ['FABMTL22999999', '', 'PE', 'BONDER', 'HEAD', 'B'],
        ['BAD', '', 'ZZ', '', '', ''],
      ],
      master,
      index,
    );
    expect(missingColumns).toEqual([]);
    expect(rows[0]).toMatchObject({ existingId: 'id-FABMTL21101101', errors: [], record: { machine: 'NEW MACHINE', unit: 'LOADING', process: 'PA', line: '#201', team: 'A' } });
    expect(rows[1]).toMatchObject({ errors: [], record: { line: '#202', floor: '2', shop: 'B', groupLine: 'MTL', team: 'B' } });
    expect(rows[2].errors).toEqual([{ code: 'REPEATED_IN_FILE' }]);
    expect(rows[3].errors.map((e) => e.code)).toEqual(['EM_NO_FORMAT', 'PROCESS_UNKNOWN', 'MACHINE_REQUIRED', 'TEAM_REQUIRED']);
    expect(previewEmNoImport([['em_no', 'line']], master, index).missingColumns).toEqual(['process', 'machine', 'team']);
  });

  it('creates a line that is not set up, with the processes of the rows that will be saved', () => {
    const { rows, newLines } = previewEmNoImport(
      [
        ['em_no', 'process', 'machine', 'team'],
        ['FABMTL29101101', 'PA', 'M', 'A'],
        ['FABMTL29101102', 'PB', 'M', 'A'],
        ['FABMTL29101103', 'PE', 'M', 'nobody'],
        ['FABMTL29101104', 'Nothing', 'M', 'A'],
      ],
      master,
      index,
      { canCreateLines: true },
    );
    expect(rows.map((r) => r.errors.map((e) => e.code))).toEqual([[], [], ['TEAM_UNKNOWN'], ['PROCESS_UNKNOWN']]);
    expect(rows[3].errors[0].params).toEqual({ process: 'Nothing' });
    expect(newLines).toEqual([{ id: '#209', factoryId: 'FA', floor: '2', processes: ['PA', 'PB'], models: [], active: true }]);
    // Without the right to save lines, the line stays unknown.
    const plain = previewEmNoImport([['em_no', 'process', 'machine', 'team'], ['FABMTL29101101', 'PA', 'M', 'A']], master, index);
    expect([plain.rows[0].errors[0].code, plain.newLines]).toEqual(['LINE_UNKNOWN', []]);
  });

  it('reads a process by its name, since codes are not shown', () => {
    const name = master.processes.find((p) => p.code === 'PB')!.name;
    const { rows } = previewEmNoImport([['em_no', 'process', 'machine', 'team'], ['FABMTL21101199', name.toUpperCase(), 'M', 'A']], master, index);
    expect(rows[0].record.process).toBe('PB');
  });

  it('takes the Budget Team columns only from a user who may change it', () => {
    const table = [
      ['em_no', 'process', 'machine', 'team', 'budget_code', 'budget_name'],
      ['FABMTL21101101', 'PA', 'CLEAN', 'A', '62999', 'Other budget'],
    ];
    // An empty budget cell keeps the stored Budget Team.
    expect(previewEmNoImport([table[0], ['FABMTL21101101', 'PA', 'CLEAN', 'A', '', '']], master, index, { canEditBudget: true }).rows[0].record.budgetCode).toBeUndefined();
    expect(previewEmNoImport(table, master, index).rows[0].record.budgetCode).toBeUndefined();
    expect(previewEmNoImport(table, master, index, { canEditBudget: true }).rows[0].record).toMatchObject({ budgetCode: '62999', budgetName: 'Other budget' });
  });

  it('writes a record as a row of the template columns', () => {
    const row = emNoCsvRow({ ...master.emNos[0], maker: 'MAKER-01', budgetCode: '62763' });
    expect(row).toHaveLength(EM_NO_COLUMNS.length);
    expect(Object.fromEntries(EM_NO_COLUMNS.map((c, i) => [c, row[i]]))).toMatchObject({
      em_no: 'FABMTL21101101', shop: 'B', group_line: 'MTL', floor: '2', line: '#201', team: 'A', budget_code: '62763', budget_name: '',
    });
  });
});

describe('any process and equipment', () => {
  it('matches every line and EM No of the team for "any process"', () => {
    expect(teamLines(master, 'A', ANY_PROCESS).map((l) => l.id)).toEqual(['#201']);
    expect(emNoOptions(master.emNos, { process: ANY_PROCESS })).toHaveLength(3);
    expect(linkProblems({ team: 'A', processStep: ANY_PROCESS, lines: ['#201'], emNo: 'FABMTL21101102' }, master, index)).toEqual([]);
  });

  it('narrows machine > unit > assembly and records the first machine, first selected line first', () => {
    const recs = [
      { ...em('FABMTL22000009', '#202', 'PE', 'BONDER'), unit: 'HEAD', assembly: 'NOZZLE' },
      { ...em('FABMTL21000009', '#201', 'PE', 'BONDER'), unit: 'HEAD', assembly: 'NOZZLE' },
      { ...em('FABMTL21000008', '#201', 'PE', 'BONDER'), unit: 'STAGE', assembly: 'CHUCK' },
      em('FABMTL21000007', '#201', 'PE', 'CLEAN'),
    ];
    expect(equipmentOptions(recs, {})).toEqual({ machines: ['BONDER', 'CLEAN'], units: [], assemblies: [] });
    expect(equipmentOptions(recs, { machine: 'BONDER', unit: 'HEAD' })).toEqual({ machines: ['BONDER', 'CLEAN'], units: ['HEAD', 'STAGE'], assemblies: ['NOZZLE'] });
    const head = { machine: 'BONDER', unit: 'HEAD', assembly: 'NOZZLE' };
    expect(matchingEquipment(recs, head, ['#202', '#201']).map((r) => r.emNo)).toEqual(['FABMTL22000009', 'FABMTL21000009']);
    expect(matchingEquipment(recs, head, ['#201', '#202'])[0].emNo).toBe('FABMTL21000009');
    expect(matchingEquipment(recs, {}, [])).toEqual([]);
  });
});
