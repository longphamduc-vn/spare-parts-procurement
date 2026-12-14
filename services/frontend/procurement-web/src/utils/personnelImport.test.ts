import { describe, expect, it } from 'vitest';
import type { TeamConfig } from '../types/personnel';
import { parsePersonnelRows } from './personnelImport';

const team: TeamConfig = {
  id: 'T2', name: 'Tech Team 2', code: 'T2', leadName: '', leadEmployeeId: '', assignedProcesses: ['PE', 'PF'], assignedLines: [], location: '', active: true,
};
const ctx = { teams: [team], processes: ['PE', 'PF', 'PA'], existing: new Set(['VH000001']) };

describe('parsePersonnelRows', () => {
  it('reads valid rows (header skipped, quoted commas kept) and reports the others', () => {
    const text = [
      'Name\tEmployee no.\tTeam\tE-mail\tPhone\tTitle\tProcess\tRole',
      'Nguyễn, Văn A\tvh000002\ttech team 2\ta@corp.test\t0900\tEngineer\tpe\t',
      'B\tVH000003\tTech Team 2\t\t\t\tPF\tLEC',
      'C\t\tTech Team 2\t\t\t\tPE',
      'D\tVH000001\tTech Team 2\t\t\t\tPE',
      'E\tVH000004\tTeam 9\t\t\t\tPE',
      'F\tVH000005\tTech Team 2\t\t\t\tPA',
      'G\tVH000003\tTech Team 2\t\t\t\tPE',
      'H\tVH000006\tTech Team 2\t\t\t\tPE\tBOSS',
    ].join('\n');
    const res = parsePersonnelRows(text, ctx);
    expect(res.members.map((m) => [m.employeeId, m.name, m.team, m.process, m.role])).toEqual([
      ['VH000002', 'Nguyễn, Văn A', 'Tech Team 2', 'PE', 'ENGINEER'],
      ['VH000003', 'B', 'Tech Team 2', 'PF', 'LEC'],
    ]);
    expect(res.errors).toHaveLength(6);
    expect(res.errors[0]).toMatch(/^Line 4: employee number/);
    expect(res.errors[1]).toMatch(/already in the list/);
    expect(res.errors[2]).toMatch(/team "Team 9"/);
    expect(res.errors[3]).toMatch(/process "PA"/);
    expect(res.errors[4]).toMatch(/twice/);
    expect(res.errors[5]).toMatch(/role "BOSS"/);
  });
});
