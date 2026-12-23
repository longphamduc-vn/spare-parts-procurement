/**
 * EMS department -> app Team. A person keeps their EMS department code; the Settings tree
 * (Team > Part > Unit) is keyed by EMS codes and carries the full EMS name of each node, so a
 * department (by code or name) maps to exactly one Team: the team itself, the team of the part,
 * or the team of the unit's part. A department is never split over several teams.
 */
import type { PartConfig, UnitConfig } from '../types/masterData';
import type { PersonnelMember, TeamConfig } from '../types/personnel';
import { translator, type Translate } from '../i18n/translate';

export interface OrgTree {
  teams: readonly TeamConfig[];
  parts: readonly PartConfig[];
  units: readonly UnitConfig[];
}

/** Department names compared without case and extra spaces. */
export const normDept = (s?: string | null): string => (s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

/** Every EMS department code and name of the tree -> its team. */
export function departmentTeamIndex(org: OrgTree): Map<string, TeamConfig> {
  const byId = new Map(org.teams.map((t) => [t.id, t]));
  const out = new Map<string, TeamConfig>();
  const add = (dept: string | undefined, team: TeamConfig | undefined) => {
    const k = normDept(dept);
    if (k && team && !out.has(k)) out.set(k, team);
  };
  for (const t of org.teams) {
    add(t.departmentCode || t.id, t);
    add(t.department, t);
  }
  const partTeam = new Map<string, TeamConfig | undefined>();
  for (const p of org.parts) {
    const team = p.team ? byId.get(p.team) : undefined;
    partTeam.set(p.code, team);
    add(p.code, team);
    add(p.department, team);
  }
  for (const u of org.units) {
    add(u.code, partTeam.get(u.part));
    add(u.department, partTeam.get(u.part));
  }
  return out;
}

/** The team of an EMS department, if the tree knows it. */
export const teamOfDepartment = (dept: string | undefined | null, index: Map<string, TeamConfig>): TeamConfig | undefined =>
  index.get(normDept(dept));

/** Does a person's saved team (name or id) name this team? */
export const isTeam = (saved: string | undefined, team: TeamConfig): boolean =>
  !!saved && (saved === team.id || normDept(saved) === normDept(team.name));

export interface UnlinkedDepartment {
  department: string;
  people: number;
}

/** EMS departments of active people that no team, part or unit carries (most people first). */
export function unlinkedDepartments(people: readonly PersonnelMember[], index: Map<string, TeamConfig>): UnlinkedDepartment[] {
  const seen = new Map<string, UnlinkedDepartment>();
  for (const p of people) {
    const k = normDept(p.departmentCode);
    if (!p.isActive || !k || index.has(k)) continue;
    const row = seen.get(k) ?? { department: (p.departmentCode ?? '').trim(), people: 0 };
    row.people += 1;
    seen.set(k, row);
  }
  return [...seen.values()].sort((a, b) => b.people - a.people || a.department.localeCompare(b.department));
}

export interface TeamMove {
  person: PersonnelMember;
  /** Team saved for the person (as saved: a name). */
  from: string;
  to: TeamConfig;
}

/** Active people whose EMS department belongs to another team than the one saved for them. */
export function teamMoves(people: readonly PersonnelMember[], index: Map<string, TeamConfig>): TeamMove[] {
  const out: TeamMove[] = [];
  for (const p of people) {
    if (!p.isActive) continue;
    const to = teamOfDepartment(p.departmentCode, index);
    if (to && !isTeam(p.team, to)) out.push({ person: p, from: p.team, to });
  }
  return out;
}

/** A part made from an EMS department, to place it under a team (code from the name, stable). */
export function partForDepartment(department: string, team: TeamConfig, taken: ReadonlySet<string>): PartConfig {
  const name = department.trim().replace(/\s+/g, ' ');
  let h = 0;
  for (const ch of normDept(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  let code = `D${h.toString(36).toUpperCase()}`;
  for (let i = 2; taken.has(code); i++) code = `D${h.toString(36).toUpperCase()}-${i}`;
  const short = name.split(' ').slice(-3).join(' ');
  return { code, name: short, department: name, team: team.id, processes: [...team.assignedProcesses], active: true };
}

export interface OrgIssue {
  area: 'PART' | 'UNIT' | 'PERSON';
  /** Part code, unit code or employee number. */
  ref: string;
  message: string;
}

/** Broken links of the organisation: parts, units and people pointing at what is gone or does not fit. */
export function orgIntegrity(org: OrgTree, people: readonly PersonnelMember[], t: Translate = translator('en')): OrgIssue[] {
  const issues: OrgIssue[] = [];
  const teamById = new Map(org.teams.map((tm) => [tm.id, tm]));
  const teamByName = new Map(org.teams.map((tm) => [normDept(tm.name), tm]));
  const partByCode = new Map(org.parts.map((p) => [p.code, p]));
  for (const p of org.parts) {
    if (!p.active) continue;
    const team = p.team ? teamById.get(p.team) : undefined;
    if (!team) {
      issues.push({ area: 'PART', ref: p.code, message: p.team ? t('setupChecks.partUnknownTeam', { part: p.name, team: p.team }) : t('setupChecks.partNoTeam', { part: p.name }) });
      continue;
    }
    if (!team.active) issues.push({ area: 'PART', ref: p.code, message: t('setupChecks.partInactiveTeam', { part: p.name, team: team.name }) });
    const extra = team.assignedProcesses.length ? p.processes.filter((c) => !team.assignedProcesses.includes(c)) : [];
    if (extra.length) issues.push({ area: 'PART', ref: p.code, message: t('setupChecks.partProcess', { part: p.name, list: extra.join(', '), team: team.name }) });
  }
  for (const u of org.units) {
    if (u.active && !partByCode.has(u.part)) issues.push({ area: 'UNIT', ref: u.code, message: t('setupChecks.unitPart', { unit: u.name, part: u.part || '—' }) });
  }
  for (const p of people) {
    if (!p.isActive) continue;
    const team = teamById.get(p.team) ?? teamByName.get(normDept(p.team));
    if (!team) {
      issues.push({ area: 'PERSON', ref: p.employeeId, message: t('setupChecks.personTeam', { name: p.name, id: p.employeeId, team: p.team || '—' }) });
      continue;
    }
    if (team.assignedProcesses.length && p.process && !team.assignedProcesses.includes(p.process)) {
      issues.push({ area: 'PERSON', ref: p.employeeId, message: t('setupChecks.personProcess', { name: p.name, id: p.employeeId, process: p.process, team: team.name }) });
    }
  }
  return issues;
}
