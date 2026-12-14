import { describe, expect, it } from 'vitest';
import type { PersonnelMember, TeamConfig } from '../../../types/personnel';
import type { PartConfig, UnitConfig } from '../../../types/masterData';
import { allowedProcesses, chipCounts, matchesFind, partOfPerson, peopleCsvRows, processesOf, teamOfPerson } from './peopleModel';

const person = (over: Partial<PersonnelMember>): PersonnelMember => ({
  id: 'EMP-S001', employeeId: 'EMP-S001', name: 'Nguyen Van An', role: 'ENGINEER', process: 'BD', processes: ['BD'],
  team: 'Assembly Team 1', isActive: true, department: 'Bonding Unit A', ...over,
});
const parts: PartConfig[] = [
  { code: 'P1', name: 'Bonding', team: 'T1', processes: ['BD', 'DB'], active: true, department: 'Bonding Part' },
  { code: 'P2', name: 'Molding', team: 'T1', processes: ['MD'], active: true, department: 'Molding Part' },
];
const units: UnitConfig[] = [{ code: 'U1', name: 'Bonding A', part: 'P1', processes: ['BD'], active: true, department: 'Bonding Unit A' }];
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

  it("finds a person's part through their EMS department (part or unit), and limits processes to it", () => {
    expect(partOfPerson(person({}), { parts, units })?.code).toBe('P1');
    expect(partOfPerson(person({ department: 'molding part' }), { parts, units })?.code).toBe('P2');
    expect(partOfPerson(person({ department: 'Elsewhere' }), { parts, units })).toBeUndefined();
    expect(allowedProcesses(parts[0], team)).toEqual(['BD', 'DB']);
    expect(allowedProcesses(undefined, team)).toEqual(['BD', 'DB', 'MD']);
    expect(teamOfPerson({ team: 'T1' }, [team])).toBe(team);
  });

  it('exports people under the given titles', () => {
    const csv = peopleCsvRows([person({ processes: ['BD', 'DB'] })], ['h'], (r) => r.toLowerCase());
    expect(csv[1]).toEqual(['EMP-S001', 'Nguyen Van An', 'engineer', '', 'BD, DB', 'BD', 'Assembly Team 1', 'Bonding Unit A', '', 'Y']);
  });
});
