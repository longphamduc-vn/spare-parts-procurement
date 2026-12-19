/**
 * People pasted from Excel (Settings > People, without procurement-api; signed in, people come
 * from EMS). Columns: Name, Employee no., Team, E-mail, Phone, Title, Processes ("PE, PF"; may be
 * empty), Role (optional). Nothing is made up: a row without an employee number, with an unknown
 * team or a process outside its team is reported, not filled with a default.
 */
import type { PersonnelMember, PersonnelRole, TeamConfig } from '../types/personnel';
import type { ProcessType } from '../types/equipment';
import type { Translate } from '../i18n/translate';
import { ApiError } from '../services/procurementApi';
import { PERSONNEL_ROLE_ORDER } from './permissions';
import { parseDelimited } from './csv';

const EMPLOYEE_NO = /^[A-Z0-9][A-Z0-9._-]{0,49}$/;
const HEADER = /^(name|full name|họ tên|tên)$/i;

export interface PersonnelImport {
  members: Omit<PersonnelMember, 'id'>[];
  /** "Line 3: ..." for every row left out. */
  errors: string[];
}

export function parsePersonnelRows(
  text: string,
  ctx: { teams: readonly TeamConfig[]; processes: readonly string[]; existing: ReadonlySet<string> },
): PersonnelImport {
  const rows = parseDelimited(text);
  // A team is written by its code (the TEAM node) or its EMS name; the code is saved.
  const teamByName = new Map(ctx.teams.flatMap((t) => [[t.name.trim().toLowerCase(), t], [t.id.trim().toLowerCase(), t]] as const));
  const seen = new Set<string>();
  const members: Omit<PersonnelMember, 'id'>[] = [];
  const errors: string[] = [];
  rows.forEach((cols, i) => {
    const line = i + 1;
    if (i === 0 && HEADER.test(cols[0] ?? '')) return;
    const [name = '', rawNo = '', teamName = '', email = '', phone = '', title = '', rawProcess = '', rawRole = ''] = cols;
    const employeeId = rawNo.trim().toUpperCase();
    const bad = (why: string) => errors.push(`Line ${line}${employeeId ? ` (${employeeId})` : ''}: ${why}`);
    if (!name.trim()) return bad('no name');
    if (!EMPLOYEE_NO.test(employeeId)) return bad('employee number missing or not valid');
    if (seen.has(employeeId)) return bad('employee number twice in the paste');
    if (ctx.existing.has(employeeId)) return bad('already in the list');
    const team = teamByName.get(teamName.trim().toLowerCase());
    if (!team) return bad(`team "${teamName}" is not in Settings > Organisation`);
    const processes = splitCodes(rawProcess);
    const allowed = team.assignedProcesses.length ? team.assignedProcesses : ctx.processes;
    const outside = processes.filter((p) => !allowed.includes(p));
    if (outside.length) return bad(`process "${joinCodes(outside)}" is not one of ${joinCodes(allowed)}`);
    const role = (rawRole.trim().toUpperCase() || 'REQUESTOR') as PersonnelRole;
    if (!PERSONNEL_ROLE_ORDER.includes(role)) return bad(`role "${rawRole}" is not ${PERSONNEL_ROLE_ORDER.join(', ')}`);
    if (email.trim() && !email.includes('@')) return bad('e-mail not valid');
    seen.add(employeeId);
    members.push({
      employeeId,
      name: name.trim(),
      role,
      ...withProcesses(processes, ''),
      team: team.id,
      email: email.trim(),
      phone: phone.trim(),
      title: title.trim(),
      isActive: true,
      notes: '',
    });
  });
  return { members, errors };
}

/** Process codes from a cell or a grid value ("PE, PF", "PE;PF" or a list): upper case, no repeats. */
export function splitCodes(value: unknown): ProcessType[] {
  const items = Array.isArray(value) ? value.map(String) : String(value ?? '').split(/[,;]/);
  return [...new Set(items.map((c) => c.trim().toUpperCase()).filter(Boolean))];
}

/** A list of process codes as one cell: joined with ", ". */
export const joinCodes = (codes: readonly string[] | undefined): string => (codes ?? []).join(', ');

/** The processes of a person; an older record with only a current process counts that one. */
export const processesOf = (p: Pick<PersonnelMember, 'process' | 'processes'>): ProcessType[] =>
  p.processes?.length ? p.processes : p.process ? [p.process] : [];

/**
 * A new process list with the current process kept in it (as the server does): a current process
 * no longer in the list gives way to the first of the list, or "" when the list is empty.
 */
export function withProcesses(processes: readonly ProcessType[], current: ProcessType): Pick<PersonnelMember, 'process' | 'processes'> {
  const list = [...processes];
  return { processes: list, process: current && list.includes(current) ? current : (list[0] ?? '') };
}

/** Codes of the server's checks on a person's processes (procurement-api personnel.py). */
export const isProcessError = (err: unknown): boolean =>
  err instanceof ApiError && (err.code === 'PROCESSES_NOT_IN_PART' || err.code === 'PROCESS_NOT_IN_LIST');

/** Server errors on a person's processes in the user's language; any other error as it came. */
export function personnelErrorText(err: unknown, t: Translate): string {
  if (!(err instanceof ApiError)) return String(err);
  if (err.code === 'PROCESSES_NOT_IN_PART')
    return t('personnel.error.processesNotInPart', "A process is not one of the person's part: {{detail}}", { detail: err.detail });
  if (err.code === 'PROCESS_NOT_IN_LIST')
    return t('personnel.error.processNotInList', "The current process must be one of the person's processes.");
  return `${err.detail} (${err.code})`;
}
