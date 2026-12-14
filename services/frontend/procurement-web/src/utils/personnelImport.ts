/**
 * People pasted from Excel (Settings > People, without procurement-api; signed in, people come
 * from EMS). Columns: Name, Employee no., Team, E-mail, Phone, Title, Process, Role (optional).
 * Nothing is made up: a row without an employee number, with an unknown team or a process
 * outside its team is reported, not filled with a default.
 */
import type { PersonnelMember, PersonnelRole, TeamConfig } from '../types/personnel';
import type { ProcessType } from '../types/equipment';
import { parseDelimited } from './csv';

const EMPLOYEE_NO = /^[A-Z0-9][A-Z0-9._-]{0,49}$/;
const ROLES: readonly PersonnelRole[] = ['ENGINEER', 'LEC', 'LEADER'];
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
  const teamByName = new Map(ctx.teams.map((t) => [t.name.trim().toLowerCase(), t]));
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
    const process = rawProcess.trim().toUpperCase();
    const allowed = team.assignedProcesses.length ? team.assignedProcesses : ctx.processes;
    if (!allowed.includes(process)) return bad(`process "${rawProcess}" is not one of ${allowed.join(', ')}`);
    const role = (rawRole.trim().toUpperCase() || 'ENGINEER') as PersonnelRole;
    if (!ROLES.includes(role)) return bad(`role "${rawRole}" is not ENGINEER, LEC or LEADER`);
    if (email.trim() && !email.includes('@')) return bad('e-mail not valid');
    seen.add(employeeId);
    members.push({
      employeeId,
      name: name.trim(),
      role,
      process: process as ProcessType,
      team: team.name,
      email: email.trim(),
      phone: phone.trim(),
      title: title.trim(),
      isActive: true,
      notes: '',
    });
  });
  return { members, errors };
}
