import { describe, expect, it } from 'vitest';
import type { ApiPersonRead } from './personnelSync';
import { fromApi, toApi } from './personnelSync';

const person: ApiPersonRead = {
  employee_no: 'VH900001',
  sso_id: 'jdoe',
  name: 'J Doe',
  email: '',
  phone: '',
  title: '',
  department: 'DB/BD Unit',
  department_code: '62710',
  ems_user_id: '',
  ems_person_id: '',
  role: 'ENGINEER',
  process: 'DB',
  processes: ['DB', 'BD'],
  team: 'T1',
  notes: '',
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
    // An older server sends no list.
    expect(fromApi({ ...person, processes: undefined }).processes).toEqual([]);
  });

  it('writes the processes only when they are part of the change', () => {
    expect(toApi({ processes: ['DB', 'BD'], process: 'BD' })).toEqual({ processes: ['DB', 'BD'], process: 'BD' });
    expect(toApi({ processes: [] })).toEqual({ processes: [] });
    // Left out or undefined: the server keeps the stored list.
    expect(toApi({ name: 'J' })).not.toHaveProperty('processes');
    expect(toApi({ processes: undefined })).toEqual({ processes: null });
  });

  it('round-trips a Technician', () => {
    const member = fromApi({ ...person, role: 'TECHNICIAN', processes: [] });
    expect(member.role).toBe('TECHNICIAN');
    expect(toApi(member)).toMatchObject({ role: 'TECHNICIAN', processes: [] });
  });
});
