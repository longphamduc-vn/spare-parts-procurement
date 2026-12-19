/** Mapping between the web's PersonnelMember and procurement-api's person (design v7 names). */
import type { PersonnelMember } from '../types';
import type { ApiPerson, ApiPersonInput } from './procurementApi';

/** On the server the employee number is the key, so it is also the id. */
export const fromApi = (p: ApiPerson): PersonnelMember => ({
  id: p.employee_no,
  employeeId: p.employee_no,
  name: p.name,
  role: p.role,
  isLead: p.is_lead,
  process: p.process,
  processes: p.processes,
  team: p.team,
  part: p.part,
  duties: p.duties ?? [],
  cc: p.contact_cc || undefined,
  email: p.email || undefined,
  phone: p.phone || undefined,
  title: p.job_title || undefined,
  isActive: p.is_active,
  notes: p.note || undefined,
  ssoId: p.sso_id,
  source: p.source,
  emsSyncedAt: p.ems_synced_at,
  appRole: p.app_role,
  isSuperAdmin: p.is_super_admin,
  appRoleGranted: p.app_role_granted,
  lastLoginAt: p.last_login_at,
  updatedAt: p.updated_at,
  departmentCode: p.ems_dept_code || undefined,
});

const FIELDS: [keyof PersonnelMember, keyof ApiPersonInput][] = [
  ['employeeId', 'employee_no'],
  ['name', 'name'],
  ['role', 'role'],
  ['isLead', 'is_lead'],
  ['process', 'process'],
  ['team', 'team'],
  ['email', 'email'],
  ['phone', 'phone'],
  ['title', 'job_title'],
  ['notes', 'note'],
  ['departmentCode', 'ems_dept_code'],
  ['isActive', 'is_active'],
  ['ssoId', 'sso_id'],
];

/** The fields present in `member` (a full person, or a patch). `part` is never sent: it is set
 * through the user's position (usersApi), the personnel routes only read it. */
export const toApi = (member: Partial<PersonnelMember>): ApiPersonInput => {
  const out: Record<string, unknown> = {};
  for (const [web, api] of FIELDS) {
    if (!(web in member)) continue;
    const value = member[web];
    if (api === 'sso_id') out[api] = typeof value === 'string' && value.trim() ? value.trim() : null;
    else if (api === 'is_active' || api === 'is_lead') out[api] = Boolean(value);
    else out[api] = value == null ? '' : String(value);
  }
  if ('processes' in member) out.processes = member.processes ? member.processes.map(String) : null;
  return out as ApiPersonInput;
};
