import { describe, expect, it } from 'vitest';
import { sampleSgTargets } from './sampleData';

describe('sample SG targets', () => {
  it('covers two months back to three ahead, each team with a department and process targets', () => {
    const store = sampleSgTargets(new Date('2026-12-09T00:00:00Z'));
    expect(Object.keys(store)).toEqual(['2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03']);
    expect(store['2026-12'].TEAM_2).toMatchObject({ teamTarget: 6000, targets: { PA: 2200, PE: 1100 } });
    // The processes add up to no more than the department target.
    for (const month of Object.values(store))
      for (const t of Object.values(month)) expect(Object.values(t.targets).reduce((n, v) => n + v, 0)).toBeLessThanOrEqual(t.teamTarget ?? 0);
    expect(store['2026-11'].TEAM_2.overReasons.PA).toBeTruthy();
  });
});

describe('withSampleSg', () => {
  it('adds the sample months and teams a saved store lacks, keeping what was saved', async () => {
    const { withSampleSg } = await import('./sampleData');
    const month = new Date().toISOString().slice(0, 7);
    const saved = { [month]: { TEAM_2: { teamTarget: 1, targets: {}, overReasons: {} } } };
    const out = withSampleSg(saved);
    expect(out[month].TEAM_2.teamTarget).toBe(1);
    expect(out[month].TEAM_EF.teamTarget).toBeGreaterThan(0);
    expect(Object.keys(out).length).toBe(6);
  });
});
