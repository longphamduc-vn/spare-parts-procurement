import type { TeamConfig } from '../types';
import { ANY_PROCESS, isAnyProcess } from './masterData';

/** "Every team": only offered to those who pick the header's scope with "all" (admin). */
export const ANY_TEAM = 'ANY';
export const isAnyTeam = (team?: string): boolean => team === ANY_TEAM;

/**
 * How the header's process and team are chosen. Signed in, only an ADMIN acting as admin picks them
 * (all included); every other role, and an admin viewing the app as one, works in the signed-in
 * user's position. Signed out (tests, offline) the role switcher decides: admin and LEC may pick
 * all, the others one.
 */
export type ScopeMode = 'locked' | 'pick' | 'pickAll';

export function scopeMode(sessionRole: string | undefined, currentRole: string): ScopeMode {
  if (sessionRole) return sessionRole === 'ADMIN' && currentRole === 'ADMIN' ? 'pickAll' : 'locked';
  return currentRole === 'ADMIN' || currentRole === 'APPROVER' ? 'pickAll' : 'pick';
}

/**
 * The team the app works for. There is no built-in default. Locked: the position team. Else the
 * stored choice ("all teams" too when the mode allows it) while Settings still has it, else the
 * position team, else the first active team. '' while Settings has no team.
 */
export function resolveCurrentTeam(
  teams: readonly Pick<TeamConfig, 'id' | 'active'>[],
  stored: string,
  positionTeam: string | undefined,
  mode: ScopeMode,
): string {
  const known = (id?: string): id is string => Boolean(id) && teams.some((t) => t.id === id);
  if (mode === 'locked' && known(positionTeam)) return positionTeam;
  if (mode === 'pickAll' && isAnyTeam(stored)) return stored;
  if (known(stored)) return stored;
  if (known(positionTeam)) return positionTeam;
  return (teams.find((t) => t.active) ?? teams[0])?.id ?? '';
}

/**
 * The process the app works for. Locked: the position's process while it is active, else all
 * processes. Pick all: the stored choice while valid, else all. Pick: the stored active process,
 * else the position's, else the first active one; '' while Settings has no process.
 */
export function resolveCurrentProcess(
  activeCodes: readonly string[],
  stored: string,
  positionProcess: string | undefined,
  mode: ScopeMode,
): string {
  const active = (code?: string): code is string => Boolean(code) && activeCodes.includes(code as string);
  if (mode === 'locked') return active(positionProcess) ? positionProcess : ANY_PROCESS;
  if (mode === 'pickAll') return isAnyProcess(stored) || active(stored) ? stored : ANY_PROCESS;
  if (active(stored)) return stored;
  if (active(positionProcess)) return positionProcess;
  return activeCodes[0] ?? '';
}

/**
 * Draft lines (the cart) whose team Settings no longer has, moved to the current team: they were
 * made with a team that is gone (once a built-in default) and the line has no team picker.
 * Returns the same array when nothing changes, so a caller can skip the save.
 */
export function withKnownTeam<T extends { team?: string }>(lines: T[], teamIds: readonly string[], team: string): T[] {
  if (!team || !teamIds.includes(team)) return lines;
  const stale = (l: T) => !l.team || !teamIds.includes(l.team);
  return lines.some(stale) ? lines.map((l) => (stale(l) ? { ...l, team } : l)) : lines;
}
