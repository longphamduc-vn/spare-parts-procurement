/**
 * People as edited on screen: the stored people plus the changes not saved yet (edits, people
 * added from EMS, people marked for deletion). Edits are kept by employee number, so a reload of
 * the list (after an EMS refresh) keeps them.
 */
import type { OrgNodeOut } from '../../../services/orgApi';
import type { ApiPersonBatchIn, EmsEmployee } from '../../../services/procurementApi';
import type { PersonnelMember, PersonnelRole } from '../../../types/personnel';
import { processesOf } from './peopleModel';

/** The fields edited in place. */
export interface PersonValues {
  team: string;
  part: string;
  role: PersonnelRole;
  isLead: boolean;
  processes: string[];
  /** The process worked on now: "" or one of `processes`. */
  process: string;
  /** Purchase-side task codes. */
  duties: string[];
  cc: string;
  isActive: boolean;
  notes: string;
}

/** A person added on screen (from EMS), not saved yet. */
export interface AddedPerson {
  person: PersonnelMember;
  values: PersonValues;
  /** EMS ids sent with a person added from EMS (not shown). */
  ems?: EmsIds;
}

export interface EmsIds {
  userId: string;
  personId: string;
}

export interface PeopleDraft {
  edits: ReadonlyMap<string, PersonValues>;
  added: ReadonlyMap<string, AddedPerson>;
  deleted: ReadonlySet<string>;
}

export const EMPTY_DRAFT: PeopleDraft = { edits: new Map(), added: new Map(), deleted: new Set() };

/** One row of the screen: the person as shown and the values as edited. */
export interface PersonLine {
  key: string;
  person: PersonnelMember;
  values: PersonValues;
  isNew: boolean;
  changed: boolean;
  deleted: boolean;
  ems?: EmsIds;
}

/** The organisation by code, as `/api/v1/org` gives it. */
export type OrgIndex = ReadonlyMap<string, OrgNodeOut>;

export const orgIndex = (items: readonly OrgNodeOut[]): OrgIndex => new Map(items.map((n) => [n.code, n]));

export const valuesOf = (p: PersonnelMember): PersonValues => ({
  team: p.team,
  part: p.part ?? '',
  role: p.role,
  isLead: !!p.isLead,
  processes: processesOf(p),
  process: p.process ?? '',
  duties: p.duties ?? [],
  cc: p.cc ?? '',
  isActive: p.isActive,
  notes: p.notes ?? '',
});

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((v, i) => v === b[i]);

export function sameValues(a: PersonValues, b: PersonValues): boolean {
  return a.team === b.team && a.part === b.part && a.role === b.role && a.isLead === b.isLead && sameList(a.processes, b.processes) &&
    a.process === b.process && sameList(a.duties, b.duties) && a.cc === b.cc &&
    a.isActive === b.isActive && a.notes === b.notes;
}

/** The stored people with the edits, then the people added on screen. */
export function peopleLines(people: readonly PersonnelMember[], draft: PeopleDraft): PersonLine[] {
  const stored = people.map((person): PersonLine => {
    const was = valuesOf(person);
    const values = draft.edits.get(person.id) ?? was;
    const deleted = draft.deleted.has(person.id);
    return { key: person.id, person, values, isNew: false, changed: !deleted && !sameValues(values, was), deleted };
  });
  const added = [...draft.added.values()].map(({ person, values, ems }): PersonLine => ({ key: person.id, person, values, ems, isNew: true, changed: true, deleted: false }));
  stored.sort((a, b) => a.person.employeeId.localeCompare(b.person.employeeId));
  return [...added, ...stored];
}

export const changeCount = (lines: readonly PersonLine[]): number => lines.filter((l) => l.changed || l.deleted).length;

export const isTeam = (org: OrgIndex, code: string): boolean => org.get(code)?.level === 'TEAM';

export const teamsOf = (org: OrgIndex): OrgNodeOut[] => [...org.values()].filter((n) => n.level === 'TEAM').sort((a, b) => a.code.localeCompare(b.code));

export const partsOf = (org: OrgIndex, team: string): OrgNodeOut[] =>
  team ? [...org.values()].filter((n) => n.level === 'PART' && n.parent_code === team).sort((a, b) => a.code.localeCompare(b.code)) : [];

/** Processes a person may pick: their part's; without a part, their team's; not placed: none. */
export function processChoices(org: OrgIndex, values: Pick<PersonValues, 'team' | 'part'>): string[] {
  const node = org.get(values.part || values.team);
  return node ? [...node.processes] : [];
}

/** A node's text in a list: the code, then the EMS name when there is one. */
/**
 * Names of sibling nodes without the words they all start with ("SITE-A Assy Technology PE/PF Part"
 * among its team's parts: "PE/PF Part"), so a narrow list still tells them apart.
 */
export function shortNames(nodes: readonly OrgNodeOut[]): Map<string, string> {
  const words = nodes.map((n) => n.ems_name.split(' '));
  let common = 0;
  if (nodes.length > 1) {
    while (words.every((w) => w.length > common + 1 && w[common] === words[0][common])) common += 1;
  }
  return new Map(nodes.map((n, i) => [n.code, words[i].slice(common).join(' ')]));
}

export const nodeText = (org: OrgIndex, code: string): string => {
  const node = org.get(code);
  return node?.ems_name ? `${code} · ${node.ems_name}` : code;
};

/**
 * New values with what follows from them: a part outside the new team is dropped; the current
 * process stays one of the list (the first one takes its place).
 */
export function settle(org: OrgIndex, before: PersonValues, patch: Partial<PersonValues>): PersonValues {
  const next = { ...before, ...patch };
  if (next.part && !partsOf(org, next.team).some((p) => p.code === next.part)) next.part = '';
  if (!next.processes.includes(next.process)) next.process = next.processes[0] ?? '';
  return next;
}

/** The team and part an EMS department puts a person in: the node with that code and the nodes above it. */
export function placeOf(org: OrgIndex, departmentCode: string): Pick<PersonValues, 'team' | 'part'> {
  const node = org.get(departmentCode);
  if (!node) return { team: '', part: '' };
  const part = node.level === 'PART' ? node.code : node.level === 'UNIT' ? node.parent_code ?? '' : '';
  return { team: node.team_code, part };
}

/** EMS employees as people added on screen; those in the list or added already are left out. */
export function withEmsPeople(draft: PeopleDraft, org: OrgIndex, employees: readonly EmsEmployee[], known: ReadonlySet<string>): PeopleDraft {
  const added = new Map(draft.added);
  for (const e of employees) {
    const id = e.employee_no.trim().toUpperCase();
    if (!id || known.has(id) || added.has(id)) continue;
    const person: PersonnelMember = {
      id, employeeId: id, name: e.name, role: 'REQUESTOR', isLead: false, process: '', processes: [], team: '', isActive: true,
      email: e.email || undefined, phone: e.phone || undefined, title: e.title || undefined, ssoId: e.sso_id || null,
      departmentCode: e.department_code || undefined, source: 'EMS',
    };
    added.set(id, { person, values: { ...valuesOf(person), ...placeOf(org, e.department_code) }, ems: { userId: e.ems_user_id, personId: e.ems_person_id } });
  }
  return { ...draft, added };
}

const batchValues = (v: PersonValues) => ({
  team: v.team, part: v.part, role: v.role, is_lead: v.isLead, processes: v.processes, process: v.process,
  duties: v.duties, contact_cc: v.cc, note: v.notes, is_active: v.isActive,
});

function newPersonIn(line: PersonLine): ApiPersonBatchIn {
  const p = line.person;
  return {
    employee_no: line.key, ...batchValues(line.values), name: p.name, sso_id: p.ssoId ?? null, email: p.email ?? '', phone: p.phone ?? '',
    job_title: p.title ?? '', ems_dept_code: p.departmentCode ?? '',
    ems_user_id: line.ems?.userId ?? '', ems_person_id: line.ems?.personId ?? '', source: p.source ?? 'MANUAL',
  };
}

/** The batch for the server: new and changed people, then the stored ones to delete. */
export function toBatch(lines: readonly PersonLine[]): { upserts: ApiPersonBatchIn[]; deletes: string[] } {
  const upserts = lines
    .filter((l) => l.changed)
    .map((l) => (l.isNew ? newPersonIn(l) : { employee_no: l.key, ...batchValues(l.values), updated_at: l.person.updatedAt }));
  return { upserts, deletes: lines.filter((l) => l.deleted).map((l) => l.key) };
}

/** A line as a person, for the export: the values as edited. */
export const lineAsPerson = (l: PersonLine): PersonnelMember => ({ ...l.person, ...l.values });
