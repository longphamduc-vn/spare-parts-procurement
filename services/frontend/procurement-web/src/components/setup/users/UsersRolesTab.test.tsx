import { afterEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { UsersRolesTab } from './UsersRolesTab';
import { ApiError, type UserList, type UserRoleEntry } from '../../../services/procurementApi';
import { translator } from '../../../i18n/translate';

const user = (sso_id: string, place: Partial<UserRoleEntry>): UserRoleEntry => ({
  sso_id, role: 'REQUESTOR', is_super_admin: false, granted: true, employee_name: sso_id, employee_number: '', department_name: '',
  role_granted_by: null, role_granted_at: null, last_login_at: null, ...place,
});
const LIST: UserList = {
  roles: ['ADMIN', 'REQUESTOR', 'VIEWER'],
  default_role: 'VIEWER',
  users: [
    user('eng01', { team: 'Team A', part: 'P1', process: 'PE' }),
    user('eng02', { team: 'Team A', part: '', process: '' }),
    user('eng03', { team: 'Team A', part: 'P1', process: 'WB' }),
  ],
};

const setPosition = vi.fn();
const getToken = () => 'token';
const session = { is_super_admin: false, user: { sso_id: 'admin01' } };
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ session, getToken, refreshSession: vi.fn() }) }));
vi.mock('../../../hooks/usePermissions', () => ({ usePermissions: () => ({ grantRoles: true }) }));
vi.mock('../../../context/LanguageContext', () => ({ useLanguage: () => ({ t: translator('en') }) }));
vi.mock('../../../context/ProcurementContext', () => ({
  useProcurement: () => ({ teamsList: [{ id: 'T1', name: 'Team A', active: true, assignedProcesses: ['PE', 'PF'] }] }),
}));
vi.mock('../../../context/MasterDataContext', () => ({
  useMasterData: () => ({
    parts: [{ code: 'P1', name: 'Part 1', team: 'T1', processes: ['PE'] }],
    processes: ['PE', 'PF', 'WB'].map((code) => ({ code, name: `${code} name`, active: true })),
  }),
}));
vi.mock('../../../services/procurementApi', async (orig) => {
  const real = await orig<typeof import('../../../services/procurementApi')>();
  return {
    ...real,
    usersApi: { ...real.usersApi, list: vi.fn(async () => LIST), setPosition: (...a: unknown[]) => setPosition(...a) },
  };
});

const processOptions = (sso: string) =>
  Array.from((screen.getByLabelText(`Process of ${sso}`) as HTMLSelectElement).options).map((o) => o.value);

describe('UsersRolesTab positions', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("offers the part's processes, else the team's, and keeps a stored one that no longer fits", async () => {
    render(<UsersRolesTab />);
    await screen.findByTestId('user-row-eng01');
    expect(processOptions('eng01')).toEqual(['', 'PE']);
    expect(processOptions('eng02')).toEqual(['', 'PE', 'PF']);
    expect(processOptions('eng03')).toEqual(['', 'WB', 'PE']);
  });

  it('shows a refused process in words', async () => {
    setPosition.mockRejectedValueOnce(new ApiError(422, 'PROCESSES_NOT_IN_PART', 'Not a process of part P1: PF.'));
    render(<UsersRolesTab />);
    await screen.findByTestId('user-row-eng02');
    fireEvent.change(screen.getByLabelText('Process of eng02'), { target: { value: 'PF' } });
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe("A process is not one of the person's part: Not a process of part P1: PF."),
    );
  });
});
