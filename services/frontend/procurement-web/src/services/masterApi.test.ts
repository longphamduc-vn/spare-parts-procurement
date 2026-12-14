import { describe, expect, it } from 'vitest';
import { SAMPLE_EM_NOS, SAMPLE_LINES, SAMPLE_TEAMS } from '../test/sample/sampleData';
import { DEFAULT_PROCESSES } from '../utils/masterData';
import { emNoFromApi, emNoToApi, lineFromApi, lineToApi, processFromApi, processToApi, teamFromApi, teamToApi } from './masterApi';

describe('master data mapping', () => {
  it('round-trips every kind', () => {
    for (const p of DEFAULT_PROCESSES) expect(processFromApi(processToApi(p))).toEqual({ ...p, note: p.note || undefined });
    for (const l of SAMPLE_LINES) expect(lineFromApi(lineToApi(l))).toEqual({ ...l, floor: l.floor || undefined, note: l.note || undefined });
    for (const t of SAMPLE_TEAMS) expect(teamFromApi(teamToApi(t))).toEqual(t);
    const em = SAMPLE_EM_NOS[0];
    const back = emNoFromApi({ ...emNoToApi(em), updated_at: null });
    expect(back.id).toBe(em.emNo);
    expect({ ...back, id: em.id }).toEqual(JSON.parse(JSON.stringify({ ...em })));
  });

  // "Load sample data (dev)" saves these on procurement-api, which checks the references.
  it('sample data passes the server checks', () => {
    const processes = new Set(DEFAULT_PROCESSES.map((p) => p.code));
    const lines = new Set(SAMPLE_LINES.map((l) => l.id));
    for (const l of SAMPLE_LINES) for (const p of l.processes) expect(processes).toContain(p);
    for (const t of SAMPLE_TEAMS) {
      t.assignedProcesses.forEach((p) => expect(processes).toContain(p));
      t.assignedLines.forEach((l) => expect(lines).toContain(l));
    }
    expect(new Set(SAMPLE_TEAMS.map((t) => t.code.toLowerCase())).size).toBe(SAMPLE_TEAMS.length);
    expect(new Set(SAMPLE_TEAMS.map((t) => t.name.toLowerCase())).size).toBe(SAMPLE_TEAMS.length);
    expect(SAMPLE_EM_NOS.length).toBeLessThanOrEqual(10_000);
    expect(new Set(SAMPLE_EM_NOS.map((e) => e.emNo.toUpperCase())).size).toBe(SAMPLE_EM_NOS.length);
    for (const e of SAMPLE_EM_NOS) {
      if (e.process) expect(processes).toContain(e.process);
      if (e.line) expect(lines).toContain(e.line);
    }
  });
});
