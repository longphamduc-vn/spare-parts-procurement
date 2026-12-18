import { describe, expect, it } from 'vitest';
import { SAMPLE_EM_NOS, SAMPLE_LINES, SAMPLE_TEAMS } from '../test/sample/sampleData';
import { DEFAULT_PROCESSES } from '../utils/masterData';
import {
  emNoFromApi,
  emNoToApi,
  lineFromApi,
  lineToApi,
  partFromApi,
  partToApi,
  processFromApi,
  processToApi,
  teamFromApi,
  teamToApi,
  unitFromApi,
  unitToApi,
} from './masterApi';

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

  it('reads an EM No row and sends only the fields the server stores', () => {
    const row = {
      em_no: 'HWBMTL21EC0101', factory: 'HW', shop: 'B', group_line: 'MTL', floor: '2', line: '#201', process: 'PA',
      machine: 'CLEAN', unit: 'LOADING', assembly: 'STAGE', element: '', maker: null, team: 'TEAM_1',
      budget_code: '', budget_name: '', created_at: 'c', updated_at: 'u',
    };
    const rec = emNoFromApi(row);
    expect(rec).toEqual({
      id: 'HWBMTL21EC0101', emNo: 'HWBMTL21EC0101', factory: 'HW', shop: 'B', groupLine: 'MTL', floor: '2', line: '#201',
      process: 'PA', machine: 'CLEAN', unit: 'LOADING', assembly: 'STAGE', element: '', maker: undefined,
      team: 'TEAM_1', budgetCode: undefined, budgetName: undefined,
    });
    const sent = emNoToApi(rec);
    // Derived parts are left out; an untouched Budget Team goes as null (kept), "" as the team's.
    expect(Object.keys(sent)).not.toContain('line');
    expect(sent).toMatchObject({ em_no: 'HWBMTL21EC0101', team: 'TEAM_1', budget_code: null, budget_name: null });
    expect(emNoToApi({ ...rec, budgetCode: '', budgetName: '' })).toMatchObject({ budget_code: '', budget_name: '' });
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

describe('Budget Team and unit processes', () => {
  const budget = { budget_code: '62700', budget_name: 'PO Module Technology Team 2', ems_budget_code: '62701' };

  it('reads the Budget Team of teams, parts and units, and the processes of a unit', () => {
    const unit = unitFromApi({ code: 'U1', name: 'DB/BD Unit', part: 'P1', processes: ['DB', 'BD'], ...budget });
    expect(unit).toMatchObject({ processes: ['DB', 'BD'], budgetCode: '62700', budgetName: 'PO Module Technology Team 2', emsBudgetCode: '62701' });
    expect(partFromApi({ code: 'P1', ...budget }).emsBudgetCode).toBe('62701');
    expect(teamFromApi({ id: 'T1', ...budget }).budgetCode).toBe('62700');
    expect(unitFromApi({ code: 'U2', part: 'P1' })).toMatchObject({ processes: [], budgetCode: undefined });
  });

  it('sends the Budget Team back as read, null when unknown (kept), never the EMS one', () => {
    const unit = unitFromApi({ code: 'U1', part: 'P1', processes: ['DB'], ...budget });
    const row = unitToApi(unit);
    expect(row).toMatchObject({ processes: ['DB'], budget_code: '62700', budget_name: 'PO Module Technology Team 2' });
    expect(row).not.toHaveProperty('ems_budget_code');
    expect(partToApi({ code: 'P1', name: 'P', processes: [], active: true })).toMatchObject({ budget_code: null, budget_name: null });
    expect(unitToApi({ code: 'U3', name: 'U', part: 'P1', active: true }).processes).toEqual([]);
    expect(teamToApi(teamFromApi({ id: 'T1', ...budget }))).toMatchObject({ budget_code: '62700', budget_name: 'PO Module Technology Team 2' });
  });
});
