import { describe, expect, it } from 'vitest';
import type { EmNoRecord } from '../types/equipment';
import type { TeamConfig } from '../types/personnel';
import {
  ANY_PROCESS,
  DEFAULT_PROCESSES,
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
  factoryId: 'FA',
  line,
  lineHex: '',
  modelProduct: '',
  process,
  machine,
  unit: 'LOADING',
  assembly: 'STAGE',
  element: '',
  status: 'ACTIVE',
  criticality: 'STANDARD',
});

const master: MasterData = {
  processes: [...DEFAULT_PROCESSES, { code: 'OLD', name: 'Retired', sortOrder: 9, active: false }],
  lines: [
    { id: 'Line #201', factoryId: 'FA', processes: ['PA', 'PB'], active: true },
    { id: 'Line #202', factoryId: 'FA', processes: ['PE'], active: true },
    { id: 'Line #203', factoryId: 'FA', processes: ['PA'], active: false },
  ],
  teams: [team('A', ['PA', 'PB'], ['Line #201', 'Line #203']), team('B', [], [])],
  emNos: [em('FABMTL21101101', 'Line #201', 'PA'), em('FABMTL21101102', 'Line #201', 'PB'), em('FABMTL22000001', 'Line #202', 'PE')],
};
const index = indexEmNos(master.emNos);

describe('linked options', () => {
  it('limits processes and lines to the team, skipping inactive ones', () => {
    expect(teamProcesses(master, 'A').map((p) => p.code)).toEqual(['PA', 'PB']);
    // A team without assignments sees every active process.
    expect(teamProcesses(master, 'B').map((p) => p.code)).toEqual(['PA', 'PB', 'PC', 'PD', 'PE', 'PF']);
    expect(teamLines(master, 'A').map((l) => l.id)).toEqual(['Line #201']);
    expect(teamLines(master, undefined, 'PE').map((l) => l.id)).toEqual(['Line #202']);
  });

  it('filters EM Nos by process and lines', () => {
    expect(emNoOptions(master.emNos, { process: 'PA' }).map((r) => r.emNo)).toEqual(['FABMTL21101101']);
    expect(emNoOptions(master.emNos, { lines: ['Line #201'] })).toHaveLength(2);
    expect(emNoOptions(master.emNos, {})).toHaveLength(3);
  });
});

describe('linkIssues', () => {
  it('accepts a purchase line that follows the links', () => {
    expect(linkIssues({ team: 'A', processStep: 'PA', lines: ['Line #201'], emNo: 'fabmtl21101101' }, master, index)).toEqual([]);
  });

  it('reports every broken link', () => {
    const issues = linkIssues({ team: 'A', processStep: 'PE', lines: ['Line #202', 'Line #999'], emNo: 'FABMTL21101101' }, master, index);
    expect(issues).toEqual([
      'Team A does not handle PE',
      'Line #202 is not a line of Team A',
      'Line #999 is not in Settings',
      'EM No FABMTL21101101 is on PA, not PE',
      'EM No FABMTL21101101 is on Line #201, not a selected line',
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
    expect(u.line.get('Line #201')).toEqual({ teams: 1, emNos: 2 });
    expect(u.process.get('PD')).toBeUndefined();
  });

  it('finds references to missing processes and lines', () => {
    const broken: MasterData = {
      ...master,
      lines: [{ id: 'Line #201', factoryId: 'FA', processes: ['PA', 'XX'], active: true }],
      teams: [team('A', ['YY'], ['Line #900'])],
      emNos: [em('FABMTL21101101', 'Line #201', 'PB'), em('FABMTL21101101', 'Line #777', 'PA')],
    };
    expect(masterIntegrity(broken).map((i) => i.message)).toEqual([
      'Line #201 runs unknown process XX',
      'Team A handles unknown process YY',
      'Team A has unknown line Line #900',
      'EM No FABMTL21101101: Line #201 does not run PB',
      'EM No FABMTL21101101 is listed twice',
      'EM No FABMTL21101101 is on unknown line Line #777',
    ]);
    expect(masterIntegrity(master)).toEqual([]);
  });
});

describe('EM No records', () => {
  it('validates format, duplicates and links', () => {
    expect(validateEmNo({ emNo: 'FABMTL21101199', line: 'Line #201', process: 'PA', machine: 'CLEAN' }, master, index)).toEqual([]);
    expect(validateEmNo({ emNo: 'short', line: 'Line #202', process: 'PA', machine: '' }, master, index)).toEqual([
      'EM No must be 14 letters or digits',
      'Line #202 does not run PA',
      'Machine is required',
    ]);
    expect(validateEmNo({ emNo: 'FABMTL21101101', line: 'Line #201', process: 'PA', machine: 'X' }, master, index)).toEqual([
      'EM No FABMTL21101101 already exists',
    ]);
    // Editing the same record is not a duplicate.
    expect(validateEmNo({ emNo: 'FABMTL21101101', line: 'Line #201', process: 'PA', machine: 'X' }, master, index, 'id-FABMTL21101101')).toEqual([]);
  });

  it('previews an import, updating existing EM Nos', () => {
    const { rows, missingColumns } = previewEmNoImport(
      [
        ['EM No', 'Line', 'Process', 'Machine', 'Unit'],
        ['FABMTL21101101', 'Line #201', 'pa', 'NEW MACHINE', ''],
        ['FABMTL22999999', 'Line #202', 'PE', 'BONDER', 'HEAD'],
        ['FABMTL22999999', 'Line #202', 'PE', 'BONDER', 'HEAD'],
        ['BAD', 'Line #5', 'ZZ', '', ''],
      ],
      master,
      index,
    );
    expect(missingColumns).toEqual([]);
    expect(rows[0]).toMatchObject({ existingId: 'id-FABMTL21101101', errors: [], record: { machine: 'NEW MACHINE', unit: 'LOADING', process: 'PA' } });
    expect(rows[1].errors).toEqual([]);
    expect(rows[2].errors).toEqual(['EM No repeated in this file']);
    expect(rows[3].errors).toHaveLength(4);
    expect(previewEmNoImport([['em_no', 'line']], master, index).missingColumns).toEqual(['process', 'machine']);
  });

  it('takes the line from the EM No and refuses an EM No saved on another line', () => {
    expect(validateEmNo({ emNo: 'FABMTL22101101', line: 'Line #201', process: 'PA', machine: 'CLEAN' }, master, index)).toEqual([
      'EM No FABMTL22101101 is on Line #202 by its line code (characters 7-8), not Line #201',
    ]);
    // No line column: every line comes from the code.
    const { rows, missingColumns } = previewEmNoImport([['em_no', 'process', 'machine'], ['FABMTL22101101', 'PE', 'BONDER']], master, index);
    expect(missingColumns).toEqual([]);
    expect(rows[0]).toMatchObject({ errors: [], record: { line: 'Line #202', lineHex: '2' } });
  });
});

describe('any process and equipment', () => {
  it('matches every line and EM No of the team for "any process"', () => {
    expect(teamLines(master, 'A', ANY_PROCESS).map((l) => l.id)).toEqual(['Line #201']);
    expect(emNoOptions(master.emNos, { process: ANY_PROCESS })).toHaveLength(3);
    expect(linkProblems({ team: 'A', processStep: ANY_PROCESS, lines: ['Line #201'], emNo: 'FABMTL21101102' }, master, index)).toEqual([]);
  });

  it('narrows machine > unit > assembly and records the first machine, first selected line first', () => {
    const recs = [
      { ...em('FABMTL22000009', 'Line #202', 'PE', 'BONDER'), unit: 'HEAD', assembly: 'NOZZLE' },
      { ...em('FABMTL21000009', 'Line #201', 'PE', 'BONDER'), unit: 'HEAD', assembly: 'NOZZLE' },
      { ...em('FABMTL21000008', 'Line #201', 'PE', 'BONDER'), unit: 'STAGE', assembly: 'CHUCK' },
      em('FABMTL21000007', 'Line #201', 'PE', 'CLEAN'),
    ];
    expect(equipmentOptions(recs, {})).toEqual({ machines: ['BONDER', 'CLEAN'], units: [], assemblies: [] });
    expect(equipmentOptions(recs, { machine: 'BONDER', unit: 'HEAD' })).toEqual({ machines: ['BONDER', 'CLEAN'], units: ['HEAD', 'STAGE'], assemblies: ['NOZZLE'] });
    const head = { machine: 'BONDER', unit: 'HEAD', assembly: 'NOZZLE' };
    expect(matchingEquipment(recs, head, ['Line #202', 'Line #201']).map((r) => r.emNo)).toEqual(['FABMTL22000009', 'FABMTL21000009']);
    expect(matchingEquipment(recs, head, ['Line #201', 'Line #202'])[0].emNo).toBe('FABMTL21000009');
    expect(matchingEquipment(recs, {}, [])).toEqual([]);
  });
});
