/** People of Settings: chips, find, the part of a person and the processes they may have. */
import type { PartConfig } from '../../../types/masterData';
import type { PersonnelMember, PersonnelRole, TeamConfig } from '../../../types/personnel';
import { normDept } from '../../../utils/orgMap';
import { formatSyncTime } from '../../../utils/itemSync';
import { PERSONNEL_ROLE_ORDER, roleLabel } from '../../../utils/permissions';

export type PeopleChip = 'all' | PersonnelRole | 'noProcess';
export const PEOPLE_CHIPS: readonly PeopleChip[] = ['all', ...PERSONNEL_ROLE_ORDER, 'noProcess'];

/** The person's processes; a person stored before the list existed has only `process`. */
const SOURCES = new Set<string>(['EMS', 'IMPORT', 'MANUAL']);
/** Where a person came from, as a label; a value from older data has no label and shows "—". */
export const sourceLabel = (source: string | undefined, t: (key: string) => string): string =>
  source && SOURCES.has(source) ? t(`setup.people.source.${source}`) : '—';

export const processesOf = (p: PersonnelMember): string[] => (p.processes ? [...p.processes] : p.process ? [p.process] : []);

export function matchesChip(p: PersonnelMember, chip: PeopleChip): boolean {
  if (chip === 'all') return true;
  if (chip === 'noProcess') return processesOf(p).length === 0;
  return p.role === chip;
}

/** Find over the shown values; `parts` lets the part be found by its name as well as its code. */
export function matchesFind(p: PersonnelMember, find: string, parts: readonly PartConfig[] = []): boolean {
  const q = find.trim().toLowerCase();
  if (!q) return true;
  const values = [p.employeeId, p.name, p.title, p.team, p.part, partName(p, parts), p.department, p.ssoId, p.email, ...processesOf(p)];
  return values.some((v) => !!v && v.toLowerCase().includes(q));
}

export function chipCounts(people: readonly PersonnelMember[]): Record<PeopleChip, number> {
  const out = Object.fromEntries(PEOPLE_CHIPS.map((c) => [c, 0])) as Record<PeopleChip, number>;
  for (const p of people) for (const c of PEOPLE_CHIPS) if (matchesChip(p, c)) out[c] += 1;
  return out;
}

/** The part a person is placed in (their position); undefined for the whole team or a code not in the organisation. */
export const partOfPerson = (p: { part?: string }, parts: readonly PartConfig[]): PartConfig | undefined =>
  p.part ? parts.find((x) => x.code === p.part) : undefined;

/** Shown name of the person's part: its name, the bare code when it is not in the organisation, '' for none. */
export const partName = (p: { part?: string }, parts: readonly PartConfig[]): string => (p.part ? partOfPerson(p, parts)?.name ?? p.part : '');

/** The team a person's saved team names (an id or a name). */
export const teamOfPerson = (p: { team: string }, teams: readonly TeamConfig[]): TeamConfig | undefined =>
  teams.find((t) => t.id === p.team) ?? teams.find((t) => normDept(t.name) === normDept(p.team));

/** Processes a person may have: their part's; without a part, their team's. */
export const allowedProcesses = (part: PartConfig | undefined, team: TeamConfig | undefined): string[] =>
  part ? [...part.processes] : team ? [...team.assignedProcesses] : [];

/** The process worked on now, shown only when the person has more than one to choose from. */
export const currentProcessNote = (p: PersonnelMember): string | undefined => (processesOf(p).length > 1 && p.process ? p.process : undefined);

/** `yyyy-MM-dd` of a stored time; empty when there is none. */
export const dayOf = (iso: string | null | undefined): string => (iso ? formatSyncTime(iso).slice(0, 10) : '');

/** Columns of the people CSV, in order; their titles are `setup.people.csv.<key>`. */
export const PEOPLE_CSV_COLUMNS = [
  'employeeNo', 'name', 'title', 'active', 'email', 'phone', 'role', 'appRole', 'login', 'superAdmin',
  'team', 'part', 'department', 'processes', 'currentProcess', 'source', 'emsSyncedAt', 'lastLogin',
] as const;
export type PeopleCsvColumn = (typeof PEOPLE_CSV_COLUMNS)[number];

/** Shown names the CSV needs (translated by the caller). */
export interface PeopleCsvLabels {
  title: (column: PeopleCsvColumn) => string;
  role: (r: PersonnelRole) => string;
  source: (s: NonNullable<PersonnelMember['source']>) => string;
  /** Shown name of a person's part, '' for none. */
  part: (p: PersonnelMember) => string;
}

const csvValue = (p: PersonnelMember, c: PeopleCsvColumn, l: PeopleCsvLabels): string => {
  switch (c) {
    case 'employeeNo': return p.employeeId;
    case 'name': return p.name;
    case 'title': return p.title ?? '';
    case 'active': return p.isActive ? 'Y' : 'N';
    case 'email': return p.email ?? '';
    case 'phone': return p.phone ?? '';
    case 'role': return l.role(p.role);
    case 'appRole': return p.appRole ? roleLabel(p.appRole) : '';
    case 'login': return p.ssoId ?? '';
    case 'superAdmin': return p.isSuperAdmin ? 'Y' : 'N';
    case 'team': return p.team;
    case 'part': return l.part(p);
    case 'department': return p.department ?? '';
    case 'processes': return processesOf(p).join(', ');
    case 'currentProcess': return p.process ?? '';
    case 'source': return p.source ? l.source(p.source) : '';
    case 'emsSyncedAt': return p.emsSyncedAt ? formatSyncTime(p.emsSyncedAt) : '';
    case 'lastLogin': return p.lastLoginAt ? formatSyncTime(p.lastLoginAt) : '';
  }
};

/** The CSV of some people: a title row, then one row per person. */
export function peopleCsvRows(people: readonly PersonnelMember[], labels: PeopleCsvLabels): string[][] {
  return [PEOPLE_CSV_COLUMNS.map(labels.title), ...people.map((p) => PEOPLE_CSV_COLUMNS.map((c) => csvValue(p, c, labels)))];
}
