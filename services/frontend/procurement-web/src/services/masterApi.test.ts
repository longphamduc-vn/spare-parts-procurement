import { afterEach, describe, expect, it, vi } from 'vitest';
import { SAMPLE_EM_NOS, SAMPLE_LINES, SAMPLE_TEAMS } from '../test/sample/sampleData';
import type { OrgImportResult, OrgImportRow } from '../types/masterData';
import { DEFAULT_PROCESSES } from '../utils/masterData';
import {
  emNoFromApi,
  emNoToApi,
  lineFromApi,
  lineToApi,
  masterApi,
  OrgImportError,
  partFromApi,
  partToApi,
  processFromApi,
  processToApi,
  teamFromApi,
  teamToApi,
  unitFromApi,
  unitToApi,
} from './masterApi';
import { ApiError } from './procurementApi';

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
      em_no: 'HWBMTL21EC0101', factory: 'HW', zone: 'B', group_line: 'MTL', floor: '2', line: '#201', shop: '', process: 'PA',
      model_product: 'Model A1', machine: 'CLEAN', unit: 'LOADING', assembly: 'STAGE', element: '', maker: null, team: 'TEAM_1',
      budget_code: '', budget_name: '', created_at: 'c', updated_at: 'u',
    };
    const rec = emNoFromApi(row);
    expect(rec).toEqual({
      id: 'HWBMTL21EC0101', emNo: 'HWBMTL21EC0101', factory: 'HW', zone: 'B', groupLine: 'MTL', floor: '2', line: '#201', shop: undefined,
      modelProduct: 'Model A1', process: 'PA', machine: 'CLEAN', unit: 'LOADING', assembly: 'STAGE', element: '', maker: undefined,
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

const respond = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('masterApi.importOrg', () => {
  afterEach(() => vi.unstubAllGlobals());
  const rows: OrgImportRow[] = [
    { department: 'Department of PO Process', team: 'PO Module Technology Team 2', part: 'DB/BD Part', unit: 'DB/BD Unit', process: 'DB', budget_team: '' },
  ];
  const preview: OrgImportResult = {
    dry_run: true,
    applied: false,
    departments: [],
    teams_without_department: [],
    rows: [{ row: 1, errors: [], warnings: [{ code: 'DEPARTMENT_SKIPPED', field: 'department', message: 'skipped' }] }],
    changes: {
      departments: { added: [], changed: [], removed: [] },
      teams: { added: ['62700'], changed: [], removed: [] },
      parts: { added: [], changed: [], removed: [] },
      units: { added: [], changed: [], removed: [] },
      processes: { added: [], changed: [], removed: [] },
    },
    counts: { added: 1, changed: 0, removed: 0 },
    in_use: [],
  };

  it('posts the rows with dry_run and returns the preview', async () => {
    const fetchMock = vi.fn().mockResolvedValue(respond(200, preview));
    vi.stubGlobal('fetch', fetchMock);
    await expect(masterApi.importOrg('tok', rows, { dryRun: true })).resolves.toEqual(preview);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/api\/v1\/master\/org\/import\?dry_run=true$/);
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ rows });
    fetchMock.mockResolvedValue(respond(200, { ...preview, dry_run: false, applied: true }));
    await masterApi.importOrg('tok', rows, { dryRun: false });
    expect(fetchMock.mock.calls[1][0]).toMatch(/dry_run=false$/);
  });

  it('throws the rows with errors of a refused import', async () => {
    const bad = [{ row: 1, errors: [{ code: 'NOT_IN_EMS', field: 'team', message: 'not in EMS' }], warnings: [] }];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respond(422, { code: 'ORG_IMPORT_INVALID', detail: '1 row(s) have errors', rows: bad })));
    const err = await masterApi.importOrg('tok', rows, { dryRun: false }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(OrgImportError);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 422, code: 'ORG_IMPORT_INVALID', rows: bad, inUse: [] });
  });

  it('throws the entries still in use', async () => {
    const inUse = [{ kind: 'units', key: 'U1', name: 'DB/BD Unit', used_by: ['3 people'] }];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respond(409, { code: 'ORG_IMPORT_IN_USE', detail: 'in use', in_use: inUse })));
    const err = await masterApi.importOrg('tok', rows, { dryRun: false }).catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 409, code: 'ORG_IMPORT_IN_USE', inUse, rows: [] });
  });

  it('passes other failures through unchanged', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respond(403, { code: 'PERMISSION_DENIED', detail: 'no' })));
    const err = await masterApi.importOrg('tok', rows, { dryRun: true }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).not.toBeInstanceOf(OrgImportError);
    expect(err).toMatchObject({ status: 403, code: 'PERMISSION_DENIED' });
  });
});

describe('masterApi.setBudget', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('puts the Budget Team of one entry and returns the stored row', async () => {
    const stored = { code: 'A/B', budget_code: '62700', budget_name: 'Team 2' };
    const fetchMock = vi.fn().mockResolvedValue(respond(200, stored));
    vi.stubGlobal('fetch', fetchMock);
    await expect(masterApi.setBudget('tok', 'units', 'A/B', { budget_code: '62700', budget_name: 'Team 2' })).resolves.toEqual(stored);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/api\/v1\/master\/units\/A%2FB\/budget$/);
    expect(init.method).toBe('PUT');
    expect(JSON.parse(String(init.body))).toEqual({ budget_code: '62700', budget_name: 'Team 2' });
  });
});
