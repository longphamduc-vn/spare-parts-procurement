import { describe, expect, it } from 'vitest';
import type { TeamConfig } from '../../../types/personnel';
import { parsePersonnelRows } from '../../../utils/personnelImport';
import { peopleErrorRows, peopleImportPreview } from './peopleImportFormat';

const team: TeamConfig = {
  id: 'T1', name: 'Assembly Team 1', code: '70001', leadName: '', leadEmployeeId: '', assignedProcesses: ['BD'], assignedLines: [], location: '', active: true,
};
const read = (text: string) =>
  peopleImportPreview(text, parsePersonnelRows(text, { teams: [team], processes: ['BD'], existing: new Set(['EMP-S001']) }));

describe('peopleImportPreview', () => {
  it('lays out each line of a paste with a header, errors without the "Line n" prefix', () => {
    const preview = read('Name\tEmployee no.\tTeam\nNguyen Van An\tEMP-S001\tAssembly Team 1\nLe Thi Cuc\tEMP-S002\tAssembly Team 1');
    expect(preview.rows.map((r) => [r.line, r.employeeNo, r.errors])).toEqual([
      [2, 'EMP-S001', ['already in the list']],
      [3, 'EMP-S002', []],
    ]);
    expect(preview.members.map((m) => m.employeeId)).toEqual(['EMP-S002']);
    expect(peopleErrorRows(preview)).toEqual([
      ['Name', 'Employee no.', 'Team', 'errors'],
      ['Nguyen Van An', 'EMP-S001', 'Assembly Team 1', 'already in the list'],
    ]);
  });

  it('gives a paste without a header the template header in the error file', () => {
    const preview = read('Le Thi Cuc\tEMP-S002\tTeam X');
    expect(preview.rows).toEqual([{ line: 1, name: 'Le Thi Cuc', employeeNo: 'EMP-S002', team: 'Team X', errors: ['team "Team X" is not in Settings > Organisation'] }]);
    const errors = peopleErrorRows(preview);
    expect(errors[0]).toEqual(['Name', 'Employee no.', 'Team', 'E-mail', 'Phone', 'Title', 'Processes', 'Role', 'errors']);
    expect(errors[1].slice(0, 3)).toEqual(['Le Thi Cuc', 'EMP-S002', 'Team X']);
    expect(errors[1].slice(-1)[0]).toBe('team "Team X" is not in Settings > Organisation');
  });

  it('is empty for an empty paste', () => {
    expect(read('').rows).toEqual([]);
    expect(peopleErrorRows(read(''))).toEqual([]);
  });
});
