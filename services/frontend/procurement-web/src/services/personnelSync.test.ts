import { describe, expect, it } from 'vitest';
import type { ApiPerson } from './procurementApi';
import { fromApi, toApi } from './personnelSync';

const person: ApiPerson = {
  employee_no: 'VH900001',
  sso_id: 'jdoe',
  name: 'J Doe',
  email: '',
  phone: '',
  job_title: '',
  ems_dept_code: '62710',
  org_code: 'P1',
  is_lead: false,
  contact_cc: '',
  note: '',
  ems_user_id: '',
  ems_person_id: '',
  role: 'REQUESTOR',
  process: 'DB',
  processes: ['DB', 'BD'],
  team: 'T1',
  part: 'P1',
  duties: [],
  is_active: true,
  source: 'MANUAL',
  ems_synced_at: null,
  created_at: '',
  updated_at: '',
  app_role: null,
  is_super_admin: false,
  app_role_granted: false,
  last_login_at: null,
};

describe('personnelSync', () => {
  it('reads the processes beside the current process', () => {
    expect(fromApi(person)).toMatchObject({ process: 'DB', processes: ['DB', 'BD'] });
  });

  it('reads the part, "" meaning the whole team', () => {
    expect(fromApi(person).part).toBe('P1');
    expect(fromApi({ ...person, part: '' }).part).toBe('');
  });

  it('never writes the part: it is set through the position', () => {
    const member = fromApi(person);
    expect(toApi(member)).not.toHaveProperty('part');
    expect(toApi({ part: 'P2', name: 'J' })).toEqual({ name: 'J' });
  });

  it('writes the processes only when they are part of the change', () => {
    expect(toApi({ processes: ['DB', 'BD'], process: 'BD' })).toEqual({ processes: ['DB', 'BD'], process: 'BD' });
    expect(toApi({ processes: [] })).toEqual({ processes: [] });
    // Left out or undefined: the server keeps the stored list.
    expect(toApi({ name: 'J' })).not.toHaveProperty('processes');
    expect(toApi({ processes: undefined })).toEqual({ processes: null });
  });

  it('round-trips a Technician', () => {
    const member = fromApi({ ...person, role: 'VIEWER', processes: [] });
    expect(member.role).toBe('VIEWER');
    expect(toApi(member)).toMatchObject({ role: 'VIEWER', processes: [] });
  });
});
