import type { TeamConfig } from '../types';
import { ANY_PROCESS, isAnyProcess } from './masterData';

/**
 * The team the app works for. There is no built-in default: the user's position team when they
 * may not switch (signed in, not ADMIN), else the stored choice while Settings still has it, else
 * the position team, else the first active team. '' while Settings has no team.
 */
export function resolveCurrentTeam(
  teams: readonly Pick<TeamConfig, 'id' | 'active'>[],
  stored: string,
  positionTeam: string | undefined,
  locked: boolean,
): string {
  const known = (id?: string): id is string => Boolean(id) && teams.some((t) => t.id === id);
  if (locked && known(positionTeam)) return positionTeam;
  if (known(stored)) return stored;
  if (known(positionTeam)) return positionTeam;
  return (teams.find((t) => t.active) ?? teams[0])?.id ?? '';
}

/**
 * The process the app works for: all processes for those who may pick all (LEC, admin); else the
 * stored one while it is an active process, else the position's, else the first active one.
 * '' while Settings has no process.
 */
export function resolveCurrentProcess(
  activeCodes: readonly string[],
  stored: string,
  positionProcess: string | undefined,
  canPickAll: boolean,
): string {
  if (canPickAll) return ANY_PROCESS;
  if (!isAnyProcess(stored) && activeCodes.includes(stored)) return stored;
  if (positionProcess && activeCodes.includes(positionProcess)) return positionProcess;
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
