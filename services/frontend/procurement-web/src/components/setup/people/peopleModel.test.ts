import { describe, expect, it } from 'vitest';
import type { PersonnelMember, TeamConfig } from '../../../types/personnel';
import type { PartConfig } from '../../../types/masterData';
import {
  allowedProcesses, chipCounts, currentProcessNote, matchesFind, partName, partOfPerson, PEOPLE_CSV_COLUMNS, peopleCsvRows, processesOf, sourceLabel, teamOfPerson,
} from './peopleModel';

const person = (over: Partial<PersonnelMember>): PersonnelMember => ({
  id: 'EMP-S001', employeeId: 'EMP-S001', name: 'Nguyen Van An', role: 'ENGINEER', process: 'BD', processes: ['BD'],
  team: 'Assembly Team 1', isActive: true, department: 'Bonding Unit A', ...over,
});
const parts: PartConfig[] = [
  { code: 'P1', name: 'Bonding', team: 'T1', processes: ['BD', 'DB'], active: true, department: 'Bonding Part' },
  { code: 'P2', name: 'Molding', team: 'T1', processes: ['MD'], active: true, department: 'Molding Part' },
];
const team: TeamConfig = {
  id: 'T1', name: 'Assembly Team 1', code: '70001', leadName: '', leadEmployeeId: '', assignedProcesses: ['BD', 'DB', 'MD'], assignedLines: [], location: '', active: true,
};

describe('peopleModel', () => {
  it('reads the processes list, or the single process of an older record', () => {
    expect(processesOf(person({ processes: ['BD', 'DB'] }))).toEqual(['BD', 'DB']);
    expect(processesOf(person({ processes: undefined, process: 'MD' }))).toEqual(['MD']);
    expect(processesOf(person({ processes: [], process: '' }))).toEqual([]);
  });

  it('counts chips by role and people without a process', () => {
    const counts = chipCounts([person({}), person({ id: '2', role: 'TECHNICIAN', processes: [], process: '' }), person({ id: '3', role: 'LEC' })]);
    expect(counts).toEqual({ all: 3, ENGINEER: 1, LEC: 1, LEADER: 0, TECHNICIAN: 1, noProcess: 1 });
  });

  it('finds by number, name, team, department and process', () => {
    expect(matchesFind(person({}), 'emp-s001')).toBe(true);
    expect(matchesFind(person({}), 'bonding unit')).toBe(true);
    expect(matchesFind(person({}), 'md')).toBe(false);
  });

  it('finds by e-mail and login name', () => {
    expect(matchesFind(person({ email: 'an.nguyen@example.com' }), 'AN.NGUYEN@')).toBe(true);
    expect(matchesFind(person({ ssoId: 'an_ops' }), 'an_ops')).toBe(true);
    expect(matchesFind(person({}), 'example.com')).toBe(false);
  });

  it('notes the process now only when there is more than one', () => {
    expect(currentProcessNote(person({ processes: ['BD', 'DB'], process: 'DB' }))).toBe('DB');
    expect(currentProcessNote(person({ processes: ['BD'], process: 'BD' }))).toBeUndefined();
    expect(currentProcessNote(person({ processes: ['BD', 'DB'], process: '' }))).toBeUndefined();
  });

  it('finds by the part code and the part name', () => {
    expect(matchesFind(person({ part: 'P2' }), 'p2', parts)).toBe(true);
    expect(matchesFind(person({ part: 'P2' }), 'molding', parts)).toBe(true);
    expect(matchesFind(person({}), 'molding', parts)).toBe(false);
  });

  it("reads a person's part from their position, not their department, and limits processes to it", () => {
    expect(partOfPerson(person({ part: 'P2' }), parts)?.code).toBe('P2');
    expect(partOfPerson(person({}), parts)).toBeUndefined();
    expect(partOfPerson(person({ part: '' }), parts)).toBeUndefined();
    expect(partOfPerson(person({ part: 'P9' }), parts)).toBeUndefined();
    expect(partName(person({ part: 'P2' }), parts)).toBe('Molding');
    expect(partName(person({ part: 'P9' }), parts)).toBe('P9');
    expect(partName(person({}), parts)).toBe('');
    expect(allowedProcesses(parts[0], team)).toEqual(['BD', 'DB']);
    expect(allowedProcesses(undefined, team)).toEqual(['BD', 'DB', 'MD']);
    expect(teamOfPerson({ team: 'T1' }, [team])).toBe(team);
  });

  it('exports every column of the table under the given titles', () => {
    const labels = { title: (c: string) => `T:${c}`, role: (r: string) => r.toLowerCase(), source: (x: string) => `src:${x}`, part: (p: PersonnelMember) => p.part ?? '' };
    const full = person({
      processes: ['BD', 'DB'], email: 'an@example.com', phone: '0123', ssoId: 'an_ops', appRole: 'APPROVER', isSuperAdmin: true,
      source: 'EMS', emsSyncedAt: '2026-03-04T05:06:00', lastLoginAt: '2026-03-05T07:08:00', title: 'Engineer II', part: 'P1',
    });
    const csv = peopleCsvRows([full, person({ processes: [], process: '' })], labels);
    expect(csv[0]).toEqual(PEOPLE_CSV_COLUMNS.map((c) => `T:${c}`));
    expect(Object.fromEntries(PEOPLE_CSV_COLUMNS.map((c, i) => [c, csv[1][i]]))).toEqual({
      employeeNo: 'EMP-S001', name: 'Nguyen Van An', title: 'Engineer II', active: 'Y', email: 'an@example.com', phone: '0123', role: 'engineer',
      appRole: 'LEC', login: 'an_ops', superAdmin: 'Y', team: 'Assembly Team 1', part: 'P1', department: 'Bonding Unit A', processes: 'BD, DB',
      currentProcess: 'BD', source: 'src:EMS', emsSyncedAt: '2026-03-04 05:06', lastLogin: '2026-03-05 07:08',
    });
    expect(csv[2]).toEqual(['EMP-S001', 'Nguyen Van An', '', 'Y', '', '', 'engineer', '', '', 'N', 'Assembly Team 1', '', 'Bonding Unit A', '', '', '', '', '']);
  });
});

describe('sourceLabel', () => {
  const t = (key: string) => `<${key}>`;
  it('labels the known sources and shows a dash for older values', () => {
    expect(sourceLabel('EMS', t)).toBe('<setup.people.source.EMS>');
    expect(sourceLabel('SEED', t)).toBe('—');
    expect(sourceLabel(undefined, t)).toBe('—');
  });
});
