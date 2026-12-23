import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useCurrentPersona } from './useCurrentPersona';
import type { LecReviewerConfig } from '../types';
import type { SessionInfo } from '../services/procurementApi';

const sessionOf = (role: string) =>
  ({ role, user: { sso_id: 'admin01', employee_number: 'EMP-S001', employee_name: 'Employee 001', department_name: 'Team A' } }) as unknown as SessionInfo;
// The same objects on every render, as in the app: new ones rerun the effects without end.
const adminSession = sessionOf('ADMIN');
const lecSession = sessionOf('LEC');
const noReviewers: LecReviewerConfig[] = [];
const team = { id: 'T1', name: 'Team 1' };
const person = { employeeId: 'EMP-S009', name: 'Employee 009', team: 'T2', process: 'PB' };

describe('useCurrentPersona: acting as a requestor', () => {
  it('lets an admin work as a requestor of People and come back', () => {
    const { result } = renderHook(() => useCurrentPersona(adminSession, noReviewers, '', team));
    act(() => result.current.actAsRequestor(person));
    expect(result.current.currentRole).toBe('REQUESTOR');
    expect(result.current.currentUser).toMatchObject({ employeeId: 'EMP-S009', name: 'Employee 009', role: 'REQUESTOR' });
    act(() => result.current.actAsRequestor(null));
    expect(result.current.currentRole).toBe('ADMIN');
    expect(result.current.currentUser).toMatchObject({ employeeId: 'EMP-S001', name: 'Employee 001' });
  });

  it('ends when the admin picks a role, and is refused to other roles', () => {
    const admin = renderHook(() => useCurrentPersona(adminSession, noReviewers, '', team)).result;
    act(() => admin.current.actAsRequestor(person));
    act(() => admin.current.setCurrentRole('LEC'));
    expect(admin.current.actingAs).toBeNull();
    expect(admin.current.currentUser.employeeId).toBe('EMP-S001');

    const lec = renderHook(() => useCurrentPersona(lecSession, noReviewers, '', team)).result;
    act(() => lec.current.actAsRequestor(person));
    expect(lec.current.actingAs).toBeNull();
  });
});
