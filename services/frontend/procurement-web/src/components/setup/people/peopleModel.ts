/** People of Settings: chips, find, the part of a person and the processes they may have. */
import type { PartConfig, UnitConfig } from '../../../types/masterData';
import type { PersonnelMember, PersonnelRole, TeamConfig } from '../../../types/personnel';
import { normDept } from '../../../utils/orgMap';
import { PERSONNEL_ROLE_ORDER } from '../../../utils/permissions';

export type PeopleChip = 'all' | PersonnelRole | 'noProcess';
export const PEOPLE_CHIPS: readonly PeopleChip[] = ['all', ...PERSONNEL_ROLE_ORDER, 'noProcess'];

/** The person's processes; a person stored before the list existed has only `process`. */
export const processesOf = (p: PersonnelMember): string[] => (p.processes ? [...p.processes] : p.process ? [p.process] : []);

export function matchesChip(p: PersonnelMember, chip: PeopleChip): boolean {
  if (chip === 'all') return true;
  if (chip === 'noProcess') return processesOf(p).length === 0;
  return p.role === chip;
}

export function matchesFind(p: PersonnelMember, find: string): boolean {
  const q = find.trim().toLowerCase();
  if (!q) return true;
  return [p.employeeId, p.name, p.title, p.team, p.department, p.ssoId, ...processesOf(p)].some((v) => !!v && v.toLowerCase().includes(q));
}

export function chipCounts(people: readonly PersonnelMember[]): Record<PeopleChip, number> {
  const out = Object.fromEntries(PEOPLE_CHIPS.map((c) => [c, 0])) as Record<PeopleChip, number>;
  for (const p of people) for (const c of PEOPLE_CHIPS) if (matchesChip(p, c)) out[c] += 1;
  return out;
}

/** The part of a person: the part, or the part of the unit, that carries their EMS department. */
export function partOfPerson(p: PersonnelMember, org: { parts: readonly PartConfig[]; units: readonly UnitConfig[] }): PartConfig | undefined {
  const dept = normDept(p.department);
  if (!dept) return undefined;
  const part = org.parts.find((x) => normDept(x.department) === dept);
  if (part) return part;
  const unit = org.units.find((u) => normDept(u.department) === dept);
  return unit ? org.parts.find((x) => x.code === unit.part) : undefined;
}

/** The team a person's saved team names (an id or a name). */
export const teamOfPerson = (p: { team: string }, teams: readonly TeamConfig[]): TeamConfig | undefined =>
  teams.find((t) => t.id === p.team) ?? teams.find((t) => normDept(t.name) === normDept(p.team));

/** Processes a person may have: their part's; without a known part, their team's. */
export const allowedProcesses = (part: PartConfig | undefined, team: TeamConfig | undefined): string[] =>
  part ? [...part.processes] : team ? [...team.assignedProcesses] : [];

/** The CSV of some people, under the given (translated) column titles. */
export function peopleCsvRows(people: readonly PersonnelMember[], headers: readonly string[], roleLabel: (r: PersonnelRole) => string): string[][] {
  return [
    [...headers],
    ...people.map((p) => [
      p.employeeId, p.name, roleLabel(p.role), p.title ?? '', processesOf(p).join(', '), p.process ?? '', p.team, p.department ?? '', p.email ?? '', p.isActive ? 'Y' : 'N',
    ]),
  ];
}
