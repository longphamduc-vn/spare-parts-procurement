import { describe, expect, it } from 'vitest';
import type { RequisitionItem } from '../types/requisition';
import { SG_DEPT_ROW, TEAM_KEY, applySgGrid, canEditSg, leaderApprovalMonth, monthRange, sessionTeams, sgOverview, applyBpTargets, bpMonth, fillBpDefaults, parseBpTable } from './sgTarget';
import { BP_TABLE } from '../data/sgBp';

describe('monthRange', () => {
  it('lists the months across a year end, capped, empty when reversed', () => {
    expect(monthRange('2026-11', '2027-02')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
    expect(monthRange('2026-01', '2030-01', 3)).toEqual(['2026-01', '2026-02', '2026-03']);
    expect(monthRange('2026-05', '2026-04')).toEqual([]);
  });
});

const req = (id: string, o: Partial<RequisitionItem> = {}): RequisitionItem =>
  ({ id, code: id, quantity: 1, estimatedPrice: 100, processStep: 'PE', team: 'T1', ...o }) as RequisitionItem;

const approvedIn = (date: string) => ({
  leaderDecision: { outcome: 'APPROVE' as const, by: 'L', enteredBy: 'E', at: `${date}T09:00:00Z`, sessionDate: date },
});

describe('leaderApprovalMonth', () => {
  it('uses the session date of an approval, nothing otherwise', () => {
    expect(leaderApprovalMonth(req('a', approvedIn('2026-12-03')))).toBe('2026-12');
    expect(leaderApprovalMonth(req('b'))).toBe('');
    expect(
      leaderApprovalMonth(req('c', { leaderDecision: { outcome: 'REJECT', by: 'L', enteredBy: 'E', at: '2026-12-03T00:00:00Z' } })),
    ).toBe('');
  });
});

describe('canEditSg', () => {
  it('lets only LEC and admin enter SG', () => {
    expect(['APPROVER', 'ADMIN', 'REQUESTOR', 'AUDITOR', 'VIEWER'].map(canEditSg)).toEqual([true, true, false, false, false]);
  });
});

describe('sgOverview', () => {
  const earlier = [
    req('a', { ...approvedIn('2026-12-02'), quantity: 2 }), // T1 PE 200
    req('b', { ...approvedIn('2026-11-28') }), // other month
    req('c', { ...approvedIn('2026-12-05'), processStep: 'PF', estimatedPrice: 50 }), // T1 PF 50
    req('x', { ...approvedIn('2026-12-05'), team: 'T2', estimatedPrice: 9999 }), // other team
  ];
  const session = [
    req('s1', { quantity: 3 }), // PE 300
    req('s2', { processStep: 'PF', estimatedPrice: 400 }), // PF 400
    req('s3'), // rejected below
    req('s4', { team: 'T2', estimatedPrice: 7777 }), // other team
  ];
  const all = [...earlier, ...session];

  it('counts only the team, per process and for the department, with what the session approves', () => {
    const o = sgOverview('2026-12', 'T1', all, session, { s3: { outcome: 'REJECT', note: 'no' } }, {
      teamTarget: 1000,
      targets: { PE: 1000, PF: 300 },
      overReasons: {},
    });
    expect(o.rows.find((r) => r.process === 'PE')).toMatchObject({ target: 1000, approved: 200, session: 300, projected: 500, over: -500 });
    expect(o.rows.find((r) => r.process === 'PF')).toMatchObject({ target: 300, approved: 50, session: 400, projected: 450, over: 150 });
    expect(o.total).toMatchObject({ process: TEAM_KEY, target: 1000, approved: 250, session: 700, projected: 950, over: -50 });
    expect(o.processTargetSum).toBe(1300);
    expect(o.missingReasons).toEqual(['PF']);
  });

  it('asks for the department reason when the team total is over, and accepts written reasons', () => {
    const data = { teamTarget: 500, targets: { PF: 300 }, overReasons: { PF: 'Line 204 setup' } };
    expect(sgOverview('2026-12', 'T1', all, session, {}, data).missingReasons).toEqual([TEAM_KEY]);
    const ok = sgOverview('2026-12', 'T1', all, session, {}, { ...data, overReasons: { ...data.overReasons, [TEAM_KEY]: 'New line ramp-up' } });
    expect(ok.missingReasons).toEqual([]);
  });

  it('uses the approved quantity of an exception', () => {
    const o = sgOverview('2026-12', 'T1', session, session, { s2: { outcome: 'APPROVE', approvedQty: 0.5 } }, undefined);
    expect(o.rows.find((r) => r.process === 'PF')!.session).toBe(200);
  });

  it('shows the team processes even without spend; no over without targets', () => {
    const o = sgOverview('2026-12', 'T1', [], [], {}, undefined, ['PA', 'PE']);
    expect(o.rows.map((r) => r.process)).toEqual(['PA', 'PE']);
    expect(o.total.over).toBeNull();
    expect(o.missingReasons).toEqual([]);
  });

  it('adds the processes the LEC picked outside the team processes', () => {
    const o = sgOverview('2026-12', 'T1', [], [], {}, { teamTarget: null, targets: {}, overReasons: {}, processes: ['WB'] }, ['PA']);
    expect(o.rows.map((r) => r.process)).toEqual(['PA', 'WB']);
  });

  it('lists the teams of a session', () => {
    expect(sessionTeams(session).sort()).toEqual(['T1', 'T2']);
  });
});

describe('applySgGrid', () => {
  it('writes the department and process rows per month, and clears deleted or renamed rows', () => {
    const months = ['2026-12', '2027-01'];
    let store = applySgGrid({}, 'T1', months, [
      { draft: { process: SG_DEPT_ROW, '2026-12': 1000, '2027-01': '' }, key: '', isNew: true },
      { draft: { process: 'PA', '2026-12': 400, '2027-01': 500 }, key: '', isNew: true },
    ], []);
    expect(store['2026-12'].T1).toMatchObject({ teamTarget: 1000, targets: { PA: 400 }, processes: ['PA'] });
    expect(store['2027-01'].T1).toMatchObject({ teamTarget: null, targets: { PA: 500 } });
    store = applySgGrid(store, 'T1', months, [{ draft: { process: 'PE', '2026-12': 300, '2027-01': 300 }, key: 'PA', isNew: false }], [SG_DEPT_ROW]);
    expect(store['2026-12'].T1).toMatchObject({ teamTarget: null, targets: { PE: 300 }, processes: ['PE'] });
  });
});

describe('reasonGroupsByProcess', () => {
  it("sums the team's spend per LEC reason group, per process and for the department", async () => {
    const { reasonGroupsByProcess, TEAM_KEY } = await import('./sgTarget');
    const r = (processStep: string, reasonGroup: string | undefined, estimatedPrice: number, team = 'T1') =>
      ({ processStep, reasonGroup, estimatedPrice, quantity: 1, team }) as unknown as RequisitionItem;
    const out = reasonGroupsByProcess([r('PA', 'New model set-up', 4000), r('PA', undefined, 26), r('PE', 'Wear part', 72), r('PE', 'Wear part', 1, 'T2')], 'T1');
    expect(out.PA).toEqual([{ group: 'New model set-up', amount: 4000 }, { group: '', amount: 26 }]);
    expect(out.PE).toEqual([{ group: 'Wear part', amount: 72 }]);
    expect(out[TEAM_KEY][0]).toEqual({ group: 'New model set-up', amount: 4000 });
  });
});

describe('fillEmptySgMonths', () => {
  it('carries the last targets forward into empty months only', async () => {
    const { fillEmptySgMonths } = await import('./sgTarget');
    const m = (team: number | null, db?: number) => ({ teamTarget: team, targets: (db === undefined ? {} : { PE: db }) as Record<string, number>, overReasons: {} });
    const store = { '2026-11': { T1: m(1000, 400) }, '2027-01': { T1: m(2000) }, '2026-12': { T2: m(5) } };
    const res = fillEmptySgMonths(store, 'T1', ['2026-12', '2027-01', '2027-02']);
    expect(res.filled).toEqual(['2026-12', '2027-02']);
    expect(res.store['2026-12'].T1).toMatchObject({ teamTarget: 1000, targets: { PE: 400 } });
    expect(res.store['2026-12'].T2.teamTarget).toBe(5);
    expect(res.store['2027-01'].T1.teamTarget).toBe(2000);
    expect(res.store['2027-02'].T1.teamTarget).toBe(2000);
    expect(fillEmptySgMonths({}, 'T1', ['2027-01']).filled).toEqual([]);
  });
});


// A BP table of a team in the layout copied from Excel (sample figures).
const BP_TEAM2 = `Team name	2026 BP Comfirmed (02-Jan-2026)												Total 2026	2027 BP Comfirmed (23-Oct-2026)												Total 2027
	Jan.26	Feb.26	Mar.26	Apr.26	May.26	Jun.26	Jul.26	Aug.26	Sep.26	Oct.26	Nov.26	Dec.26		Jan.27	Feb.27	Mar.27	Apr.27	May.27	Jun.27	Jul.27	Aug.27	Sep.27	Oct.27	Nov.27	Dec.27	
Assembly Technology Team 2	 101,319 	 107,882 	 109,421 	 46,454 	 41,991 	 50,068 	 80,714 	 113,461 	 115,249 	 84,303 	 71,991 	 15,490 	 938,343 	 142,887 	 221,968 	 144,297 	 176,169 	 211,560 	 160,774 	 253,326 	 219,241 	 141,883 	 220,085 	 122,331 	 200,294 	 2,214,814 
`;

describe('BP table import', () => {
  const teams = [{ id: 'TEAM_2', name: 'Assembly Technology Team 2' }];

  it('reads month headers and leaves Total columns out', () => {
    expect(bpMonth('Jan.26')).toBe('2026-01');
    expect(bpMonth('Dec.27')).toBe('2027-12');
    expect(bpMonth('Total 2026')).toBe('');
    expect(bpMonth('')).toBe('');
  });

  it('takes the 24 monthly department targets of the team', () => {
    const res = parseBpTable(BP_TEAM2, teams);
    expect(res.errors).toEqual([]);
    expect(res.unknownTeams).toEqual([]);
    expect(res.months).toHaveLength(24);
    const t = res.targets.TEAM_2;
    expect(Object.keys(t)).toHaveLength(24);
    expect(t['2026-01']).toBe(101319);
    expect(t['2026-12']).toBe(15490);
    expect(t['2027-07']).toBe(253326);
    expect(Object.entries(t).filter(([m]) => m.startsWith('2026')).reduce((n, [, v]) => n + v, 0)).toBe(938343);
    expect(Object.entries(t).filter(([m]) => m.startsWith('2027')).reduce((n, [, v]) => n + v, 0)).toBe(2214815); // Excel's Total shows 2,214,814 (rounded cells)
  });

  it('reports a team that is not in Settings and keeps process targets when applied', () => {
    expect(parseBpTable(BP_TEAM2, []).unknownTeams).toEqual(['Assembly Technology Team 2']);
    const store = { '2026-01': { TEAM_2: { teamTarget: 5, targets: { PE: 3 } as Record<string, number>, overReasons: {} } } };
    const out = applyBpTargets(store, { TEAM_2: { '2026-01': 101319, '2026-02': 107882 } });
    expect(out['2026-01'].TEAM_2).toEqual({ teamTarget: 101319, targets: { PE: 3 }, overReasons: {} });
    expect(out['2026-02'].TEAM_2.teamTarget).toBe(107882);
  });
});

describe('BP defaults', () => {
  it('the bundled BP is the confirmed table of team 2', () => {
    const t = parseBpTable(BP_TABLE, [{ id: 'T2', name: 'Assembly Technology Team 2' }]).targets.T2;
    expect(Object.keys(t)).toHaveLength(24);
    expect(t['2026-01']).toBe(101319);
  });
  it('fills only months without a department target', () => {
    const store = { '2026-01': { T2: { teamTarget: 90000, targets: {}, overReasons: {} } } };
    const out = fillBpDefaults(store, { T2: { '2026-01': 101319, '2026-02': 107882 } });
    expect(out['2026-01'].T2.teamTarget).toBe(90000);
    expect(out['2026-02'].T2.teamTarget).toBe(107882);
    expect(fillBpDefaults(store, {})).toBe(store);
  });
});
