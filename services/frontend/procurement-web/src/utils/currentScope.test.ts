import { describe, expect, it } from 'vitest';
import { ANY_TEAM, resolveCurrentProcess, resolveCurrentTeam, scopeMode, withKnownTeam } from './currentScope';
import { ANY_PROCESS } from './masterData';

const teams = [
  { id: 'T-OLD', active: false },
  { id: 'T-A', active: true },
  { id: 'T-B', active: true },
];

describe('scopeMode', () => {
  it('lets only an admin acting as admin pick when signed in; signed out the role switcher decides', () => {
    expect(scopeMode('ADMIN', 'ADMIN')).toBe('pickAll');
    expect(scopeMode('ADMIN', 'APPROVER')).toBe('locked');
    expect(scopeMode('APPROVER', 'APPROVER')).toBe('locked');
    expect(scopeMode('REQUESTOR', 'REQUESTOR')).toBe('locked');
    expect(scopeMode(undefined, 'APPROVER')).toBe('pickAll');
    expect(scopeMode(undefined, 'REQUESTOR')).toBe('pick');
  });
});

describe('resolveCurrentTeam', () => {
  it('has no built-in team: empty while Settings has none', () => {
    expect(resolveCurrentTeam([], 'TEAM_2', 'T-A', 'locked')).toBe('');
  });
  it('replaces a stored team Settings does not have with the position team, then the first active one', () => {
    expect(resolveCurrentTeam(teams, 'TEAM_2', 'T-B', 'pick')).toBe('T-B');
    expect(resolveCurrentTeam(teams, 'TEAM_2', undefined, 'pick')).toBe('T-A');
  });
  it('keeps a known stored choice for someone who picks, the position team for someone locked', () => {
    expect(resolveCurrentTeam(teams, 'T-A', 'T-B', 'pickAll')).toBe('T-A');
    expect(resolveCurrentTeam(teams, 'T-A', 'T-B', 'locked')).toBe('T-B');
  });
  it('keeps "all teams" only for an admin', () => {
    expect(resolveCurrentTeam(teams, ANY_TEAM, 'T-B', 'pickAll')).toBe(ANY_TEAM);
    expect(resolveCurrentTeam(teams, ANY_TEAM, 'T-B', 'pick')).toBe('T-B');
    expect(resolveCurrentTeam(teams, ANY_TEAM, 'T-B', 'locked')).toBe('T-B');
  });
});

describe('resolveCurrentProcess', () => {
  it('locks a non-admin to the position process, else all processes', () => {
    expect(resolveCurrentProcess(['PA', 'PB'], 'PA', 'PB', 'locked')).toBe('PB');
    expect(resolveCurrentProcess(['PA', 'PB'], 'PA', undefined, 'locked')).toBe(ANY_PROCESS);
    expect(resolveCurrentProcess(['PA', 'PB'], 'PA', 'PE', 'locked')).toBe(ANY_PROCESS);
  });
  it('keeps an admin pick, all processes included, while it is valid', () => {
    expect(resolveCurrentProcess(['PA', 'PB'], 'PB', 'PA', 'pickAll')).toBe('PB');
    expect(resolveCurrentProcess(['PA'], ANY_PROCESS, 'PA', 'pickAll')).toBe(ANY_PROCESS);
    expect(resolveCurrentProcess(['PA'], 'PE', 'PA', 'pickAll')).toBe(ANY_PROCESS);
  });
  it('replaces a process Settings does not have when picking one', () => {
    expect(resolveCurrentProcess(['PA', 'PB'], 'PE', 'PB', 'pick')).toBe('PB');
    expect(resolveCurrentProcess(['PA', 'PB'], ANY_PROCESS, undefined, 'pick')).toBe('PA');
    expect(resolveCurrentProcess(['PA', 'PB'], 'PB', 'PA', 'pick')).toBe('PB');
    expect(resolveCurrentProcess([], 'PE', undefined, 'pick')).toBe('');
  });
});

describe('withKnownTeam', () => {
  const ids = ['T-A', 'T-B'];
  it('moves draft lines of a team Settings does not have to the current team', () => {
    const lines = [{ id: 1, team: 'TEAM_2' }, { id: 2, team: 'T-B' }];
    expect(withKnownTeam(lines, ids, 'T-A')).toEqual([{ id: 1, team: 'T-A' }, { id: 2, team: 'T-B' }]);
  });
  it('returns the same array when nothing changes or the current team is unknown', () => {
    const lines = [{ team: 'T-B' }];
    expect(withKnownTeam(lines, ids, 'T-A')).toBe(lines);
    const stale = [{ team: 'TEAM_2' }];
    expect(withKnownTeam(stale, ids, '')).toBe(stale);
  });
});
