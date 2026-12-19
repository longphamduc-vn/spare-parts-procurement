/** People of Settings: chips, find and the CSV export. */
import type { PersonnelMember, PersonnelRole } from '../../../types/personnel';
import type { Scope } from '../ScopeFilter';
import { formatSyncTime } from '../../../utils/itemSync';
import { PERSONNEL_ROLE_ORDER, roleLabel } from '../../../utils/permissions';
import { DUTY_FUNCTIONS, functionsOf, type DutyFunction } from '../../../utils/duties';

export type PeopleChip = 'all' | PersonnelRole | 'lead' | DutyFunction | 'noProcess' | 'noTeam';
export const PEOPLE_CHIPS: readonly PeopleChip[] = ['all', ...PERSONNEL_ROLE_ORDER, 'lead', ...DUTY_FUNCTIONS, 'noProcess', 'noTeam'];

const isFunction = (chip: PeopleChip): chip is DutyFunction => (DUTY_FUNCTIONS as readonly string[]).includes(chip);

/** Whether a saved team is a team of the organisation; by default any team counts. */
export type IsTeam = (code: string) => boolean;
const anyTeam: IsTeam = (code) => !!code;

/** The person's processes; a person stored before the list existed has only `process`. */
const SOURCES = new Set<string>(['EMS', 'IMPORT', 'MANUAL', 'LOGIN']);
/** Where a person came from, as a label; a value from older data has no label and shows "—". */
export const sourceLabel = (source: string | undefined, t: (key: string) => string): string =>
  source && SOURCES.has(source) ? t(`setup.people.source.${source}`) : '—';

export const processesOf = (p: PersonnelMember): string[] => (p.processes ? [...p.processes] : p.process ? [p.process] : []);

export function matchesChip(p: PersonnelMember, chip: PeopleChip, isTeam: IsTeam = anyTeam): boolean {
  if (chip === 'all') return true;
  if (chip === 'lead') return !!p.isLead;
  if (chip === 'noProcess') return processesOf(p).length === 0;
  // The purchase side works outside the team tree: they are not "No team".
  if (chip === 'noTeam') return !isTeam(p.team) && !(p.duties ?? []).length;
  if (isFunction(chip)) return functionsOf(p.duties ?? []).includes(chip);
  return p.role === chip;
}

/** A person of the team who works on the process ('' is any). */
export const matchesScope = (p: PersonnelMember, scope: Scope): boolean =>
  (!scope.team || p.team === scope.team) && (!scope.process || processesOf(p).includes(scope.process));

/** Find over the shown values (team and part by their codes). */
export function matchesFind(p: PersonnelMember, find: string): boolean {
  const q = find.trim().toLowerCase();
  if (!q) return true;
  const values = [p.employeeId, p.name, p.title, p.team, p.part, p.departmentCode, p.ssoId, p.email, p.cc, ...processesOf(p), ...(p.duties ?? [])];
  return values.some((v) => !!v && v.toLowerCase().includes(q));
}

export function chipCounts(people: readonly PersonnelMember[], isTeam: IsTeam = anyTeam): Record<PeopleChip, number> {
  const out = Object.fromEntries(PEOPLE_CHIPS.map((c) => [c, 0])) as Record<PeopleChip, number>;
  for (const p of people) for (const c of PEOPLE_CHIPS) if (matchesChip(p, c, isTeam)) out[c] += 1;
  return out;
}

/** `yyyy-MM-dd` of a stored time; empty when there is none. */
export const dayOf = (iso: string | null | undefined): string => (iso ? formatSyncTime(iso).slice(0, 10) : '');

/** Columns of the people CSV, in order; their titles are `setup.people.csv.<key>`. */
export const PEOPLE_CSV_COLUMNS = [
  'employeeNo', 'name', 'title', 'active', 'email', 'phone', 'role', 'lead', 'appRole', 'login', 'superAdmin',
  'team', 'part', 'department', 'processes', 'currentProcess', 'duties', 'cc', 'source', 'emsSyncedAt', 'lastLogin',
] as const;
export type PeopleCsvColumn = (typeof PEOPLE_CSV_COLUMNS)[number];

/** Shown names the CSV needs (translated by the caller). */
export interface PeopleCsvLabels {
  title: (column: PeopleCsvColumn) => string;
  role: (r: PersonnelRole) => string;
  source: (s: NonNullable<PersonnelMember['source']>) => string;
  /** Shown name of a person's part, '' for none. */
  part: (p: PersonnelMember) => string;
  /** Shown name of a task code. */
  duty: (code: string) => string;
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
    case 'lead': return p.isLead ? 'Y' : 'N';
    case 'appRole': return p.appRole ? roleLabel(p.appRole) : '';
    case 'login': return p.ssoId ?? '';
    case 'superAdmin': return p.isSuperAdmin ? 'Y' : 'N';
    case 'team': return p.team;
    case 'part': return l.part(p);
    case 'department': return p.departmentCode ?? '';
    case 'processes': return processesOf(p).join(', ');
    case 'currentProcess': return p.process ?? '';
    case 'duties': return (p.duties ?? []).map(l.duty).join(', ');
    case 'cc': return p.cc ?? '';
    case 'source': return p.source ? l.source(p.source) : '';
    case 'emsSyncedAt': return p.emsSyncedAt ? formatSyncTime(p.emsSyncedAt) : '';
    case 'lastLogin': return p.lastLoginAt ? formatSyncTime(p.lastLoginAt) : '';
  }
};

/** The CSV of some people: a title row, then one row per person. */
export function peopleCsvRows(people: readonly PersonnelMember[], labels: PeopleCsvLabels): string[][] {
  return [PEOPLE_CSV_COLUMNS.map(labels.title), ...people.map((p) => PEOPLE_CSV_COLUMNS.map((c) => csvValue(p, c, labels)))];
}
