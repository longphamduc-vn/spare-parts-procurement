import { describe, expect, it } from 'vitest';
import { NEXACRO_ITEMS_DB, NexacroItemInfo } from '../data/nexacroItems';
import type { ReplenishmentRule, SubstituteGroup } from '../types/replenishment';
import { parseDelimited, toCsv } from './csv';
import { ImportContext, RULE_TEMPLATE_LAYOUT, applyRuleImport, exportRulesTable, parseDate, previewRuleImport, ruleTemplateTable, templateExample } from './ruleImport';

const NOW = new Date('2026-11-23T00:00:00Z');
const BASE = NEXACRO_ITEMS_DB['QCAC06726'];
const db: Record<string, NexacroItemInfo> = {
  A: { ...BASE, item_code: 'A', min_order_qty: 5 },
  B: { ...BASE, item_code: 'B', min_order_qty: 1 },
  C: { ...BASE, item_code: 'C', min_order_qty: 1 },
};

function ctx(overrides: Partial<ImportContext> = {}): ImportContext {
  return {
    lookup: (c) => db[c] ?? null,
    existingRules: [],
    teams: [
      { id: 'TEAM_2', name: 'Assembly Technology Team 2' },
      { id: 'TEAM_BC', name: 'PB PC Team' },
    ],
    defaultTeam: 'TEAM_2',
    makeId: (() => {
      let n = 0;
      return () => `new-${++n}`;
    })(),
    existingGroups: [],
    demandTypes: ['BM', 'MP', 'PD'],
    resolveOwner: (id) => (id === 'EMP-2' ? 'Second User' : null),
    currentUser: { employeeId: 'EMP-1', name: 'First User' },
    now: NOW,
    processes: ['PA', 'PB', 'PC', 'PD', 'PE', 'PF'],
    ...overrides,
  };
}

const HEADER = 'qcode\tcycle\tlast_ordered\tremind_days\tmin_stock\ttarget_stock\torder_qty\tdemand_type\tem_no\towner_id\tsubstitute_group\tgroup_primary\tnote';
const preview = (lines: string[], c = ctx()) => previewRuleImport(parseDelimited([HEADER, ...lines].join('\n')), c);

describe('parseDate', () => {
  it('accepts ISO, day-first and Excel serial dates and rejects impossible dates', () => {
    expect(parseDate('2026-11-01')).toBe('2026-11-01T00:00:00.000Z');
    expect(parseDate('01/11/2026')).toBe('2026-11-01T00:00:00.000Z');
    expect(parseDate('46327')?.slice(0, 10)).toBe('2026-11-01');
    expect(parseDate('2026-02-30')).toBeNull();
  });
});

describe('previewRuleImport', () => {
  it('requires a qcode column', () => {
    expect(previewRuleImport([['foo'], ['bar']], ctx()).missingColumns).toEqual(['qcode']);
  });

  it('builds NEW and UPDATE rules with parsed cycle and owner', () => {
    const existing: ReplenishmentRule[] = [
      { id: 'rB', itemCode: 'B', team: 'TEAM_2', orderQty: 1, ownerId: 'EMP-1', ownerName: 'x', createdAt: '2026-01-01', updatedAt: '' },
    ];
    const p = preview(
      ['A\tMONTHLY\t2026-11-01\t5\t\t\t10\tMP\t\tEMP-2\t\t\t', 'B\t\t\t\t3\t6\t\tPD\t\t\t\t\t'],
      ctx({ existingRules: existing }),
    );
    expect(p.counts).toEqual({ NEW: 1, UPDATE: 1, ERROR: 0 });
    expect(p.rows[0].rule).toMatchObject({
      periodic: { intervalDays: 30, remindDays: 5, lastOrderedAt: '2026-11-01T00:00:00.000Z' },
      orderQty: 10,
      ownerName: 'Second User',
    });
    expect(p.rows[1].rule).toMatchObject({ id: 'rB', minStock: 3, targetStock: 6, orderQty: 3, createdAt: '2026-01-01' });
    expect(p.rows[0].rule).toMatchObject({ team: 'TEAM_2', processStep: undefined });
  });

  it('reports row errors without stopping the other rows', () => {
    const p = preview([
      'NOPE\t\t\t\t5\t\t\t\t\t\t\t\t',
      'A\t\t\t\tabc\t\t\t\t\t\t\t\t',
      'A\t\t\t\t5\t2\t\t\t\t\t\t\t',
      'B\t\t\t\t\t\t\t\t\t\t\t\t',
      'C\t\t\t\t1\t\t\tXX\t\tEMP-9\t\t\t',
      'C\tWEEKLY\t\t\t\t\t\t\t\t\t\t\t',
    ]);
    const errs = p.rows.map((r) => r.errors.join('; '));
    expect(errs[0]).toMatch(/not found/);
    expect(errs[1]).toMatch(/min_stock must be a whole number/);
    expect(errs[2]).toMatch(/target_stock \(2\) is below min_stock/);
    expect(errs[3]).toMatch(/Set a cycle, a min_stock, or both/);
    expect(errs[4]).toMatch(/demand_type "XX".*owner_id EMP-9/);
    expect(errs[5]).toMatch(/cycle must be/);
  });

  it('warns about MOQ mismatch and defaults; later duplicates win', () => {
    const p = preview(['A\t\t\t\t5\t\t7\t\t\t\t\t\t', 'A\t\t\t\t6\t\t\t\t\t\t\t\t']);
    expect(p.rows[0].status).toBe('ERROR');
    expect(p.rows[0].errors).toContain('Overridden by line 3');
    expect(p.rows[1].warnings.join()).toMatch(/Duplicate of line 2/);
    expect(p.rows[1].rule?.orderQty).toBe(5);
  });

  it('rejects moving a code out of another substitute group', () => {
    const groups: SubstituteGroup[] = [
      { id: 'g', name: 'OLD', direction: 'TWO_WAY', primaryCode: 'A', codes: ['A'], createdBy: 'x', updatedAt: '' },
    ];
    const p = preview(['A\t\t\t\t5\t\t\t\t\t\tNEW\t\t'], ctx({ existingGroups: groups }));
    expect(p.rows[0].errors.join()).toMatch(/already in substitute group "OLD"/);
  });
});

describe('custom names on import', () => {
  it('sets a name where there is none and joins different team names with " / "', () => {
    const table = parseDelimited('qcode\tcustom_name\tmin_stock\nA\tAir hose\t5\nB\tNew name\t5');
    const names: Record<string, string> = { B: 'Old name' };
    const p = previewRuleImport(table, ctx({ customNameFor: (c) => names[c] }));
    expect(p.rows[1].warnings.join()).toMatch(/Name becomes "Old name \/ New name"/);
    const r = applyRuleImport(p, 'MERGE', [], [], { employeeId: 'EMP-1' }, NOW, () => 'g', (c) => names[c]);
    expect(r.customNames).toEqual({ A: 'Air hose', B: 'Old name / New name' });
  });
});

describe('several teams on one code', () => {
  const header = 'qcode\tteam\tprocess\tmin_stock\tmin_mode';
  const run = (lines: string[], existing: ReplenishmentRule[] = []) =>
    previewRuleImport(parseDelimited([header, ...lines].join('\n')), ctx({ existingRules: existing }));

  it('keeps one rule per code + team + process and accepts team names', () => {
    const p = run(['A\tTEAM_2\tPE\t5\tPOOLED', 'A\tPB PC Team\t\t3\tPOOLED', 'A\tTEAM_2\tPA\t2\t']);
    expect(p.counts).toEqual({ NEW: 3, UPDATE: 0, ERROR: 0 });
    expect(p.rows.map((r) => [r.rule?.team, r.rule?.processStep, r.rule?.minStockMode])).toEqual([
      ['TEAM_2', 'PE', 'POOLED'],
      ['TEAM_BC', undefined, 'POOLED'],
      ['TEAM_2', 'PA', undefined],
    ]);
  });

  it('updates the matching team rule and rejects unknown teams, processes and modes', () => {
    const existing: ReplenishmentRule[] = [
      { id: 'tab', itemCode: 'A', team: 'TEAM_BC', orderQty: 1, ownerId: 'x', ownerName: 'x', createdAt: 'c', updatedAt: 'u' },
    ];
    const p = run(['A\tTEAM_BC\t\t4\t', 'A\tNOPE\t\t4\t', 'B\t\tXYZ\t4\t', 'C\t\t\t4\tMAYBE'], existing);
    expect(p.rows[0]).toMatchObject({ status: 'UPDATE', rule: { id: 'tab' } });
    expect(p.rows[1].errors.join()).toMatch(/team "NOPE"/);
    expect(p.rows[2].errors.join()).toMatch(/process "XYZ"/);
    expect(p.rows[3].errors.join()).toMatch(/min_mode "MAYBE"/);
  });

  it('allows only one SHARED minimum per code, across the file and existing rules', () => {
    const shared: ReplenishmentRule[] = [
      { id: 's', itemCode: 'A', team: 'TEAM_BC', minStock: 5, minStockMode: 'SHARED', orderQty: 1, ownerId: 'x', ownerName: 'x', createdAt: 'c', updatedAt: 'u' },
    ];
    expect(run(['A\tTEAM_2\t\t4\tSHARED'], shared).rows[0].errors.join()).toMatch(/shared minimum/);
    const inFile = run(['B\tTEAM_2\t\t4\tSHARED', 'B\tTEAM_BC\t\t4\tSHARED']);
    expect(inFile.rows.map((r) => r.status)).toEqual(['NEW', 'ERROR']);
  });
});

describe('applyRuleImport', () => {
  const user = { employeeId: 'EMP-1' };
  const ids = () => {
    let n = 0;
    return () => `id-${++n}`;
  };
  const old: ReplenishmentRule = {
    id: 'old',
    team: 'TEAM_2',
    itemCode: 'C', orderQty: 1, minStock: 1, ownerId: 'EMP-1', ownerName: 'x', createdAt: '', updatedAt: '',
  };

  it('merges rules and creates groups with the explicit primary', () => {
    const p = preview(['A\t\t\t\t5\t\t\t\t\t\tHOSE\t\t', 'B\t\t\t\t5\t\t\t\t\t\tHOSE\tY\t']);
    const r = applyRuleImport(p, 'MERGE', [old], [], user, NOW, ids());
    expect(r.rules.map((x) => x.itemCode).sort()).toEqual(['A', 'B', 'C']);
    expect(r.groups).toEqual([expect.objectContaining({ id: 'id-1', name: 'HOSE', codes: ['A', 'B'], primaryCode: 'B' })]);
  });

  it('ADD_ONLY skips existing codes; REPLACE drops rules not in the file', () => {
    const p = preview(['C\t\t\t\t9\t\t\t\t\t\t\t\t', 'A\t\t\t\t5\t\t\t\t\t\t\t\t']);
    const add = applyRuleImport(p, 'ADD_ONLY', [old], [], user, NOW, ids());
    expect(add).toMatchObject({ applied: 1, skipped: 1 });
    expect(add.rules.find((x) => x.itemCode === 'C')?.minStock).toBe(1);

    const onlyA = preview(['A\t\t\t\t5\t\t\t\t\t\t\t\t']);
    expect(applyRuleImport(onlyA, 'REPLACE', [old], [], user, NOW, ids()).rules.map((x) => x.itemCode)).toEqual(['A']);
  });

  it('keeps an existing group primary unless the file marks one', () => {
    const groups: SubstituteGroup[] = [
      { id: 'g', name: 'HOSE', direction: 'TWO_WAY', primaryCode: 'C', codes: ['C'], createdBy: 'x', updatedAt: '' },
    ];
    const p = preview(['A\t\t\t\t5\t\t\t\t\t\tHOSE\t\t'], ctx({ existingGroups: groups }));
    const r = applyRuleImport(p, 'MERGE', [], groups, user, NOW, ids());
    expect(r.groups[0]).toMatchObject({ codes: ['C', 'A'], primaryCode: 'C' });
  });
});

describe('export round trip', () => {
  it('re-imports an exported table to the same rules', () => {
    const rules: ReplenishmentRule[] = [
      {
        id: 'rt', team: 'TEAM_BC', processStep: 'PE',
        itemCode: 'A', periodic: { intervalDays: 90, lastOrderedAt: '2026-10-01T00:00:00.000Z', remindDays: 4 },
        orderQty: 10, demandType: 'MP', ownerId: 'EMP-1', ownerName: 'First User', note: 'has, comma',
        createdAt: 'c', updatedAt: 'u',
      },
    ];
    const csv = toCsv(exportRulesTable(rules));
    const p = previewRuleImport(parseDelimited(csv), ctx());
    expect(p.rows[0].rule).toMatchObject({
      itemCode: 'A',
      team: 'TEAM_BC',
      processStep: 'PE',
      periodic: { intervalDays: 90, lastOrderedAt: '2026-10-01T00:00:00.000Z', remindDays: 4 },
      orderQty: 10,
      demandType: 'MP',
      note: 'has, comma',
    });
  });

  it('writes readable titles that import back, without the substitute group columns', () => {
    const table = ruleTemplateTable(templateExample([{ id: 'T-A', active: true }, { id: 'T-B', active: true }, { id: 'T-OLD', active: false }], [{ code: 'PX', active: true }], 'T-B'));
    expect(table[0]).toEqual(RULE_TEMPLATE_LAYOUT.map((c) => c.title));
    // Examples use the user's own teams and processes, the current team first; none written in code.
    const teamCol = RULE_TEMPLATE_LAYOUT.findIndex((c) => c.key === 'team');
    expect(table.slice(1).map((r) => r[teamCol])).toEqual(['T-B', 'T-A', 'T-B']);
    expect(ruleTemplateTable(templateExample([], [], '')).length).toBe(3);
    expect(table[0]).not.toContain('substitute_group');
    const p = previewRuleImport(table, ctx());
    expect(p.missingColumns).not.toContain('qcode');
    expect(p.missingColumns).not.toContain('min_mode');
    expect(p.missingColumns).not.toContain('lead_time_days');
  });
});

