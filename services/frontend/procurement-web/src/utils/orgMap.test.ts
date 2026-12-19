import { describe, expect, it } from 'vitest';
import type { PersonnelMember, TeamConfig } from '../types/personnel';
import { departmentTeamIndex, partForDepartment, teamMoves, teamOfDepartment, unlinkedDepartments } from './orgMap';

const team = (id: string, name: string, department?: string): TeamConfig => ({
  id, name, code: id, leadName: '', leadEmployeeId: '', assignedProcesses: ['PE'], assignedLines: [], location: '', active: true, department,
});
const t1 = team('T1', 'Tech Team 1', 'SITE-A Assy Technology Team 1');
const t2 = team('T2', 'Tech Team 2');
const org = {
  teams: [t1, t2],
  parts: [{ code: 'P1', name: 'PE Part', department: 'SITE-A Assy Tech 2 PE/PF Part', team: 'T2', processes: ['PE'], active: true }],
  units: [{ code: 'U1', name: 'PE B1', part: 'P1', department: 'SITE-A Assy Tech 2 PE/PF B1 Unit', active: true }],
};
const person = (no: string, department: string, teamName: string, isActive = true): PersonnelMember => ({
  id: no, employeeId: no, name: no, role: 'REQUESTOR', process: 'PE', team: teamName, isActive, departmentCode: department,
});

describe('orgMap', () => {
  const index = departmentTeamIndex(org);

  it('maps a team, a part and a unit department to their team (case and spaces ignored)', () => {
    expect(teamOfDepartment('site-a assy technology  team 1', index)?.id).toBe('T1');
    expect(teamOfDepartment('SITE-A Assy Tech 2 PE/PF Part', index)?.id).toBe('T2');
    expect(teamOfDepartment('SITE-A Assy Tech 2 PE/PF B1 Unit', index)?.id).toBe('T2');
    expect(teamOfDepartment('Other', index)).toBeUndefined();
  });

  it('lists the departments no team knows, active people only', () => {
    const people = [person('1', 'X Dept', 'T'), person('2', 'X Dept', 'T'), person('3', 'Y Dept', 'T', false), person('4', 'SITE-A Assy Tech 2 PE/PF Part', 'Tech Team 2')];
    expect(unlinkedDepartments(people, index)).toEqual([{ department: 'X Dept', people: 2 }]);
  });

  it('finds people whose department belongs to another team', () => {
    const people = [person('1', 'SITE-A Assy Tech 2 PE/PF B1 Unit', 'Tech Team 1'), person('2', 'SITE-A Assy Tech 2 PE/PF B1 Unit', 'T2')];
    const moves = teamMoves(people, index);
    expect(moves.map((m) => [m.person.id, m.from, m.to.id])).toEqual([['1', 'Tech Team 1', 'T2']]);
  });

  it('makes a part for a department with a stable, free code', () => {
    const a = partForDepartment('X  Dept', t2, new Set());
    expect(a).toMatchObject({ department: 'X Dept', team: 'T2', processes: ['PE'] });
    expect(partForDepartment('x dept', t2, new Set()).code).toBe(a.code);
    expect(partForDepartment('X Dept', t2, new Set([a.code])).code).toBe(`${a.code}-2`);
  });
});

describe('orgIntegrity', () => {
  it('reports parts, units and people that do not fit the tree', async () => {
    const { orgIntegrity } = await import('./orgMap');
    const tree = {
      teams: [t1, { ...t2, active: false }],
      parts: [
        { code: 'P1', name: 'Ok', team: 'T1', processes: ['PE'], active: true },
        { code: 'P2', name: 'Lost', team: 'T9', processes: [], active: true },
        { code: 'P3', name: 'Wide', team: 'T1', processes: ['PE', 'PA'], active: true },
        { code: 'P4', name: 'Sleeping', team: 'T2', processes: [], active: true },
      ],
      units: [{ code: 'U9', name: 'Orphan', part: 'PX', active: true }],
    };
    const people = [person('1', '', 'Tech Team 1'), person('2', '', 'Gone Team'), { ...person('3', '', 'T1'), process: 'PA' }];
    expect(orgIntegrity(tree, people).map((i) => `${i.area}:${i.ref}`)).toEqual([
      'PART:P2', 'PART:P3', 'PART:P4', 'UNIT:U9', 'PERSON:2', 'PERSON:3',
    ]);
  });
});
