import { describe, expect, it } from 'vitest';
import type { PersonnelMember } from '../../../types/personnel';
import { chipCounts, matchesChip, matchesFind, PEOPLE_CSV_COLUMNS, peopleCsvRows, processesOf, sourceLabel } from './peopleModel';

const person = (over: Partial<PersonnelMember>): PersonnelMember => ({
  id: 'EMP-S001', employeeId: 'EMP-S001', name: 'Nguyen Van An', role: 'ENGINEER', process: 'BD', processes: ['BD'],
  team: 'T1', isActive: true, department: 'Bonding Unit A', ...over,
});

describe('peopleModel', () => {
  it('reads the processes list, or the single process of an older record', () => {
    expect(processesOf(person({ processes: ['BD', 'DB'] }))).toEqual(['BD', 'DB']);
    expect(processesOf(person({ processes: undefined, process: 'MD' }))).toEqual(['MD']);
    expect(processesOf(person({ processes: [], process: '' }))).toEqual([]);
  });

  it('counts chips by role, people without a process and people without a team', () => {
    const counts = chipCounts([person({}), person({ id: '2', role: 'TECHNICIAN', processes: [], process: '' }), person({ id: '3', role: 'LEC', team: '' })]);
    expect(counts).toEqual({ all: 3, ENGINEER: 1, LEC: 1, LEADER: 0, TECHNICIAN: 1, PURCHASER: 0, MASTER_CODE: 0, APPRAISAL: 0, noProcess: 1, noTeam: 1 });
  });

  it('counts a saved team that is not a team of the organisation as no team, the purchase side aside', () => {
    const isTeam = (code: string) => code === 'T1';
    expect(matchesChip(person({ team: 'Old team name' }), 'noTeam', isTeam)).toBe(true);
    expect(matchesChip(person({}), 'noTeam', isTeam)).toBe(false);
    expect(matchesChip(person({ team: '', duties: ['PURCHASER.ASSIGN'] }), 'noTeam', isTeam)).toBe(false);
  });

  it('filters by the function of a task', () => {
    const buyer = person({ duties: ['PURCHASER.QUOTE', 'MASTER_CODE.ACTIVE_CODE'] });
    expect(matchesChip(buyer, 'PURCHASER')).toBe(true);
    expect(matchesChip(buyer, 'MASTER_CODE')).toBe(true);
    expect(matchesChip(buyer, 'APPRAISAL')).toBe(false);
  });

  it('finds by number, department, part code and process', () => {
    expect(matchesFind(person({}), 'emp-s001')).toBe(true);
    expect(matchesFind(person({}), 'bonding unit')).toBe(true);
    expect(matchesFind(person({ part: 'P2' }), 'p2')).toBe(true);
    expect(matchesFind(person({}), 'md')).toBe(false);
  });

  it('finds by e-mail and login name', () => {
    expect(matchesFind(person({ email: 'an.nguyen@example.com' }), 'AN.NGUYEN@')).toBe(true);
    expect(matchesFind(person({ ssoId: 'an_ops' }), 'an_ops')).toBe(true);
    expect(matchesFind(person({}), 'example.com')).toBe(false);
  });

  it('exports every column of the table under the given titles', () => {
    const labels = { title: (c: string) => `T:${c}`, role: (r: string) => r.toLowerCase(), source: (x: string) => `src:${x}`, part: (p: PersonnelMember) => p.part ?? '', duty: (d: string) => `duty:${d}` };
    const full = person({
      processes: ['BD', 'DB'], email: 'an@example.com', phone: '0123', ssoId: 'an_ops', appRole: 'APPROVER', isSuperAdmin: true,
      source: 'EMS', emsSyncedAt: '2026-03-04T05:06:00', lastLoginAt: '2026-03-05T07:08:00', title: 'Engineer II', part: 'P1',
      duties: ['PURCHASER.QUOTE'], cc: 'boss@example.com',
    });
    const csv = peopleCsvRows([full, person({ processes: [], process: '' })], labels);
    expect(csv[0]).toEqual(PEOPLE_CSV_COLUMNS.map((c) => `T:${c}`));
    expect(Object.fromEntries(PEOPLE_CSV_COLUMNS.map((c, i) => [c, csv[1][i]]))).toEqual({
      employeeNo: 'EMP-S001', name: 'Nguyen Van An', title: 'Engineer II', active: 'Y', email: 'an@example.com', phone: '0123', role: 'engineer',
      appRole: 'LEC', login: 'an_ops', superAdmin: 'Y', team: 'T1', part: 'P1', department: 'Bonding Unit A', processes: 'BD, DB',
      currentProcess: 'BD', duties: 'duty:PURCHASER.QUOTE', cc: 'boss@example.com', source: 'src:EMS', emsSyncedAt: '2026-03-04 05:06', lastLogin: '2026-03-05 07:08',
    });
    expect(csv[2]).toEqual(['EMP-S001', 'Nguyen Van An', '', 'Y', '', '', 'engineer', '', '', 'N', 'T1', '', 'Bonding Unit A', '', '', '', '', '', '', '']);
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
