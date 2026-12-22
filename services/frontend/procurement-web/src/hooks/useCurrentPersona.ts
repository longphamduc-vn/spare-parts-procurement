import { useCallback, useEffect, useState } from 'react';
import type { LecReviewerConfig, TeamType, UserProfile, UserRole } from '../types';
import type { SessionInfo } from '../services/procurementApi';
import { offlineData } from '../data/offlineData';

/**
 * Who the app acts as before a session gives the real user: an LEC reviewer from Settings for the
 * LEC role, else the offline persona of the role (tests), else only the role. Signed in, the
 * session's user replaces it.
 */
function personaOf(role: UserRole, reviewer: LecReviewerConfig | undefined): Partial<UserProfile> {
  if (role === 'LEC' && reviewer) {
    return {
      employeeId: reviewer.employeeId,
      name: reviewer.name,
      role,
      title: reviewer.title,
      ...(reviewer.team ? { teamLabel: reviewer.team } : {}),
    };
  }
  return { employeeId: '', name: '', title: '', ...offlineData().personas[role], role };
}

function initialUser(role: UserRole, lecReviewers: LecReviewerConfig[], team: CurrentTeam): UserProfile {
  const reviewer = lecReviewers.find((r) => r.id === 'lec-1') || lecReviewers[0];
  if (role === 'LEC' && reviewer) {
    return { employeeId: reviewer.employeeId, name: reviewer.name, role, team: team.id, teamLabel: reviewer.team || team.name, title: reviewer.title };
  }
  return { team: team.id, teamLabel: team.name, ...personaOf(role === 'ADMIN' ? 'ADMIN' : 'REQUESTOR', undefined) } as UserProfile;
}

/** A person of People an admin registers for while testing as a requestor. */
export interface ActingRequestor {
  employeeId: string;
  name: string;
  team: string;
  process: string;
}

/** The current team (from Settings, see ProcurementContext): id and name. */
export interface CurrentTeam {
  id: TeamType;
  name: string;
}

/**
 * The role and the user the app acts as. The role comes from procurement-api; only an ADMIN may
 * look at the app as another role.
 */
export function useCurrentPersona(
  session: SessionInfo | null,
  lecReviewers: LecReviewerConfig[],
  activeLecReviewerId: string,
  currentTeam: CurrentTeam,
) {
  const initialRole: UserRole = session?.role ?? 'REQUESTOR';
  const [currentRole, setCurrentRoleState] = useState<UserRole>(initialRole);
  const [currentUser, setCurrentUser] = useState<UserProfile>(() => initialUser(initialRole, lecReviewers, currentTeam));
  const [actingAs, setActingAs] = useState<ActingRequestor | null>(null);

  useEffect(() => {
    const reviewer = lecReviewers.find((r) => r.id === activeLecReviewerId) || lecReviewers[0];
    setCurrentUser((prev) => ({ ...prev, ...personaOf(currentRole, reviewer) }));
  }, [currentRole, activeLecReviewerId, lecReviewers]);

  // The user's team follows the current team.
  useEffect(() => {
    setCurrentUser((prev) => ({ ...prev, team: currentTeam.id, teamLabel: session?.user?.department_name || currentTeam.name || prev.teamLabel }));
  }, [currentTeam.id, currentTeam.name, session?.user?.department_name]);

  // Signed in: the identity is the real user, or the requestor an admin tests as. Runs after the
  // persona effect above (same deps), so it always wins.
  const sessionUser = session?.user ?? null;
  useEffect(() => {
    if (actingAs) {
      setCurrentUser((prev) => ({ ...prev, employeeId: actingAs.employeeId, name: actingAs.name, role: 'REQUESTOR' }));
      return;
    }
    if (!sessionUser) return;
    setCurrentUser((prev) => ({
      ...prev,
      employeeId: sessionUser.employee_number || sessionUser.sso_id,
      name: sessionUser.employee_name || sessionUser.sso_id,
      role: currentRole,
      teamLabel: sessionUser.department_name || prev.teamLabel,
    }));
  }, [sessionUser, currentRole, activeLecReviewerId, lecReviewers, actingAs]);

  const sessionRole = session?.role ?? null;
  useEffect(() => {
    if (sessionRole) setCurrentRoleState(sessionRole);
  }, [sessionRole]);

  const setCurrentRole = useCallback((role: UserRole) => {
    if (sessionRole && sessionRole !== 'ADMIN') return; // the server decides the role
    setActingAs(null);
    setCurrentRoleState(role);
  }, [sessionRole]);

  /**
   * An admin tests as a requestor of People: the app works as that person (role, team, process)
   * and registers requisitions for them, which procurement-api allows an admin. null ends it.
   */
  const actAsRequestor = useCallback((person: ActingRequestor | null) => {
    if (sessionRole && sessionRole !== 'ADMIN') return;
    setActingAs(person);
    setCurrentRoleState(person ? 'REQUESTOR' : sessionRole ?? 'ADMIN');
  }, [sessionRole]);

  return { currentRole, setCurrentRole, currentUser, setCurrentUser, actingAs, actAsRequestor };
}
