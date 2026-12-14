import { useCallback, useEffect, useState } from 'react';
import type { LecReviewerConfig, TeamType, UserProfile, UserRole } from '../types';
import type { SessionInfo } from '../services/procurementApi';

/** Sample persona of a role (signed out); signed in, the session's user replaces it. */
function personaOf(role: UserRole, reviewer: LecReviewerConfig | undefined): Partial<UserProfile> {
  if (role === 'APPROVER') {
    return {
      employeeId: reviewer ? reviewer.employeeId : 'VH900014',
      name: reviewer ? reviewer.name : 'Ha Van Son',
      role,
      title: reviewer ? reviewer.title : 'Technician / LEC Reviewer',
      teamLabel: reviewer ? reviewer.team : 'Assembly Technology Team 2',
    };
  }
  if (role === 'ADMIN') {
    return {
      employeeId: 'VH900011',
      name: 'Trinh Thi Nga',
      role: 'ADMIN',
      title: 'Team Leader - Assembly Technology Team 2',
      team: 'TEAM_2',
      teamLabel: 'Assembly Technology Team 2',
    };
  }
  return {
    employeeId: 'VH900000',
    name: 'Nguyen Van An',
    role,
    title: 'Equipment Engineer',
    team: 'TEAM_2',
    teamLabel: 'Assembly Technology Team 2',
  };
}

function initialUser(role: UserRole, lecReviewers: LecReviewerConfig[], team: TeamType): UserProfile {
  const reviewer = lecReviewers.find((r) => r.id === 'lec-1') || lecReviewers[0];
  if (role === 'APPROVER' && reviewer) {
    return { employeeId: reviewer.employeeId, name: reviewer.name, role, team, teamLabel: reviewer.team, title: reviewer.title };
  }
  return { team: 'TEAM_2', ...personaOf(role === 'ADMIN' ? 'ADMIN' : 'REQUESTOR', undefined) } as UserProfile;
}

/**
 * The role and the user the app acts as. The role comes from procurement-api; only an ADMIN may
 * look at the app as another role.
 */
export function useCurrentPersona(
  session: SessionInfo | null,
  lecReviewers: LecReviewerConfig[],
  activeLecReviewerId: string,
  currentTeam: TeamType,
) {
  const initialRole: UserRole = session?.role ?? 'REQUESTOR';
  const [currentRole, setCurrentRoleState] = useState<UserRole>(initialRole);
  const [currentUser, setCurrentUser] = useState<UserProfile>(() => initialUser(initialRole, lecReviewers, currentTeam));

  useEffect(() => {
    const reviewer = lecReviewers.find((r) => r.id === activeLecReviewerId) || lecReviewers[0];
    setCurrentUser((prev) => ({ ...prev, ...personaOf(currentRole, reviewer) }));
  }, [currentRole, activeLecReviewerId, lecReviewers]);

  // Signed in: the identity is the real user, not a sample persona. Runs after the persona
  // effect above (same deps), so it always wins.
  const sessionUser = session?.user ?? null;
  useEffect(() => {
    if (!sessionUser) return;
    setCurrentUser((prev) => ({
      ...prev,
      employeeId: sessionUser.employee_number || sessionUser.sso_id,
      name: sessionUser.employee_name || sessionUser.sso_id,
      role: currentRole,
      teamLabel: sessionUser.department_name || prev.teamLabel,
    }));
  }, [sessionUser, currentRole, activeLecReviewerId, lecReviewers]);

  const sessionRole = session?.role ?? null;
  useEffect(() => {
    if (sessionRole) setCurrentRoleState(sessionRole);
  }, [sessionRole]);

  const setCurrentRole = useCallback((role: UserRole) => {
    if (sessionRole && sessionRole !== 'ADMIN') return; // the server decides the role
    setCurrentRoleState(role);
  }, [sessionRole]);

  return { currentRole, setCurrentRole, currentUser, setCurrentUser };
}
