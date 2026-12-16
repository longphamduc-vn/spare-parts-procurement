import { describe, expect, it } from 'vitest';
import { resolveCurrentProcess, resolveCurrentTeam, withKnownTeam } from './currentScope';
import { ANY_PROCESS } from './masterData';

const teams = [
  { id: 'T-OLD', active: false },
  { id: 'T-A', active: true },
  { id: 'T-B', active: true },
];

describe('resolveCurrentTeam', () => {
  it('has no built-in team: empty while Settings has none', () => {
    expect(resolveCurrentTeam([], 'TEAM_2', 'T-A', true)).toBe('');
  });
  it('replaces a stored team Settings does not have with the position team, then the first active one', () => {
    expect(resolveCurrentTeam(teams, 'TEAM_2', 'T-B', false)).toBe('T-B');
    expect(resolveCurrentTeam(teams, 'TEAM_2', undefined, false)).toBe('T-A');
  });
  it('keeps a known stored choice for someone who may switch, the position team for someone who may not', () => {
    expect(resolveCurrentTeam(teams, 'T-A', 'T-B', false)).toBe('T-A');
    expect(resolveCurrentTeam(teams, 'T-A', 'T-B', true)).toBe('T-B');
  });
});

describe('resolveCurrentProcess', () => {
  it('is all processes for LEC and admin', () => {
    expect(resolveCurrentProcess(['PA'], 'PA', 'PA', true)).toBe(ANY_PROCESS);
  });
  it('replaces a process Settings does not have', () => {
    expect(resolveCurrentProcess(['PA', 'PB'], 'PE', 'PB', false)).toBe('PB');
    expect(resolveCurrentProcess(['PA', 'PB'], ANY_PROCESS, undefined, false)).toBe('PA');
    expect(resolveCurrentProcess(['PA', 'PB'], 'PB', 'PA', false)).toBe('PB');
    expect(resolveCurrentProcess([], 'PE', undefined, false)).toBe('');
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
