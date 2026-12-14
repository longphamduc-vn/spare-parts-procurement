/** Mapping between the web's PersonnelMember and procurement-api's person. */
import type { PersonnelMember, PersonnelRole } from '../types';
import type { ApiPerson, ApiPersonInput } from './procurementApi';

/** A person as read: procurementApi.ts's ApiPerson has no `processes` and no TECHNICIAN yet (org-structure-plan). */
export type ApiPersonRead = Omit<ApiPerson, 'role'> & { role: PersonnelRole; processes?: string[] };
/** Fields written; `processes: null` (or left out) keeps the stored list. */
export type ApiPersonWrite = ApiPersonInput & { processes?: string[] | null };

/** On the server the employee number is the key, so it is also the id. */
export const fromApi = (p: ApiPersonRead): PersonnelMember => ({
  id: p.employee_no,
  employeeId: p.employee_no,
  name: p.name,
  role: p.role,
  process: p.process,
  processes: p.processes ?? [],
  team: p.team,
  email: p.email || undefined,
  phone: p.phone || undefined,
  title: p.title || undefined,
  isActive: p.is_active,
  notes: p.notes || undefined,
  ssoId: p.sso_id,
  department: p.department || undefined,
  source: p.source,
  emsSyncedAt: p.ems_synced_at,
  appRole: p.app_role,
  isSuperAdmin: p.is_super_admin,
  appRoleGranted: p.app_role_granted,
  lastLoginAt: p.last_login_at,
});

const FIELDS: [keyof PersonnelMember, keyof ApiPersonInput][] = [
  ['employeeId', 'employee_no'],
  ['name', 'name'],
  ['role', 'role'],
  ['process', 'process'],
  ['team', 'team'],
  ['email', 'email'],
  ['phone', 'phone'],
  ['title', 'title'],
  ['notes', 'notes'],
  ['department', 'department'],
  ['isActive', 'is_active'],
  ['ssoId', 'sso_id'],
];

/** The fields present in `member` (a full person, or a patch). */
export const toApi = (member: Partial<PersonnelMember>): ApiPersonWrite => {
  const out: Record<string, unknown> = {};
  for (const [web, api] of FIELDS) {
    if (!(web in member)) continue;
    const value = member[web];
    if (api === 'sso_id') out[api] = typeof value === 'string' && value.trim() ? value.trim() : null;
    else if (api === 'is_active') out[api] = Boolean(value);
    else out[api] = value == null ? '' : String(value);
  }
  if ('processes' in member) out.processes = member.processes ? member.processes.map(String) : null;
  return out as ApiPersonWrite;
};
