import { describe, expect, it } from 'vitest';
import { NEXACRO_ITEMS_DB, NexacroItemInfo } from '../data/nexacroItems';
import type { ReplenishmentRule, SubstituteGroup } from '../types/replenishment';
import {
  SuggestionContext,
  buildSuggestions,
  evaluateRule,
  mergeCustomName,
  minStockThreshold,
  periodicSchedule,
  roundToMoq,
  ruleConflicts,
  sameScope,
} from './replenishment';

const NOW = new Date('2026-11-23T00:00:00Z');
const BASE = NEXACRO_ITEMS_DB['QCAC06726'];

function item(code: string, overrides: Partial<NexacroItemInfo> = {}): NexacroItemInfo {
  return {
    ...BASE,
    item_code: code,
    available_qty: 10,
    transfer_qty: 0,
    min_order_qty: 1,
    unit_price_sp: 10,
    interlock_stop_po: false,
    interlock_disuse: false,
    ...overrides,
  };
}

let seq = 0;
function rule(overrides: Partial<ReplenishmentRule> = {}): ReplenishmentRule {
  seq += 1;
  return {
    id: `r${seq}`,
    itemCode: 'A',
    team: 'TEAM_2',
    orderQty: 4,
    ownerId: 'EMP-1',
    ownerName: 'Tester',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function ctx(items: NexacroItemInfo[], overrides: Partial<SuggestionContext> = {}): SuggestionContext {
  const db = new Map(items.map((i) => [i.item_code, i]));
  return {
    now: NOW,
    lookup: (c) => db.get(c) ?? null,
    groups: [],
    rules: [],
    prepLines: [],
    openRequisitions: [],
    openQtyByCode: new Map(),
    snoozedUntil: {},
    ...overrides,
  };
}

const periodic = (lastOrderedAt: string, remindDays = 7) => ({ intervalDays: 30, lastOrderedAt, remindDays });

describe('roundToMoq / periodicSchedule', () => {
  it('rounds up to the MOQ multiple and never returns less than one MOQ', () => {
    expect(roundToMoq(7, 5)).toBe(10);
    expect(roundToMoq(0, 5)).toBe(5);
    expect(roundToMoq(3, 0)).toBe(3);
  });

  it('counts whole days to the next order, negative when overdue', () => {
    expect(periodicSchedule('2026-11-01T00:00:00Z', 30, NOW).daysUntilDue).toBe(8);
    expect(periodicSchedule('2026-10-01T00:00:00Z', 30, NOW).daysUntilDue).toBe(-23);
  });
});

describe('evaluateRule: minimum stock', () => {
  it('returns null at or above the minimum', () => {
    expect(evaluateRule(rule({ minStock: 10 }), ctx([item('A')]))).toBeNull();
  });

  it('refills up to the target and reports BELOW_MIN, or OUT_OF_STOCK at zero', () => {
    expect(evaluateRule(rule({ minStock: 8, targetStock: 20 }), ctx([item('A', { available_qty: 5 })]))).toMatchObject({
      urgency: 'BELOW_MIN',
      shortfall: 15,
      suggestedQty: 15,
      estimatedCost: 150,
    });
    expect(evaluateRule(rule({ minStock: 2 }), ctx([item('A', { available_qty: 0 })]))?.urgency).toBe('OUT_OF_STOCK');
  });

  it('counts every team’s open orders, so one team’s order covers the others', () => {
    const c = ctx([item('A', { available_qty: 2 })], { openQtyByCode: new Map([['A', 8]]) });
    expect(evaluateRule(rule({ minStock: 10, team: 'TEAM_BC' }), c)).toBeNull();
  });

  it('POOLED: threshold is the sum of the pooled minimums, shortfall split by share', () => {
    const a = rule({ minStock: 6, minStockMode: 'POOLED', team: 'T1' });
    const b = rule({ minStock: 4, minStockMode: 'POOLED', team: 'T2' });
    const own = rule({ minStock: 50, team: 'T3' }); // OWN rules do not join the pool
    const rules = [a, b, own];
    expect(minStockThreshold(a, rules)).toEqual({ min: 10, target: 10, share: 0.6 });

    const c = ctx([item('A', { available_qty: 8 })], { rules });
    expect(evaluateRule(a, { ...c, lookup: () => item('A', { available_qty: 12 }) })).toBeNull(); // 12 >= 10
    expect(evaluateRule(a, c)).toMatchObject({ shortfall: 2, suggestedQty: 2, minStockMode: 'POOLED' }); // ceil(2 * 0.6)
    expect(evaluateRule(b, c)).toMatchObject({ shortfall: 1, suggestedQty: 1 }); // ceil(2 * 0.4)
  });

  it('pools stock across a two-way substitute group and buys a purchasable substitute', () => {
    const group: SubstituteGroup = {
      id: 'g', name: 'G', direction: 'TWO_WAY', primaryCode: 'A', codes: ['A', 'B', 'C'], createdBy: 'x', updatedAt: '',
    };
    const covered = [item('A', { available_qty: 2 }), item('B', { available_qty: 9 }), item('C', { available_qty: 0 })];
    expect(evaluateRule(rule({ minStock: 10 }), ctx(covered, { groups: [group] }))).toBeNull();

    const empty = [
      item('A', { available_qty: 0, interlock_stop_po: true }),
      item('B', { available_qty: 0, unit_price_sp: 30 }),
      item('C', { available_qty: 0, unit_price_sp: 20, min_order_qty: 5 }),
    ];
    expect(evaluateRule(rule({ minStock: 3 }), ctx(empty, { groups: [group] }))).toMatchObject({
      purchaseCode: 'C',
      blocked: false,
      suggestedQty: 5,
    });
  });
});

describe('evaluateRule: periodic, paused, snoozed', () => {
  it('is UPCOMING inside the reminder window and OVERDUE after the due date', () => {
    expect(evaluateRule(rule({ periodic: periodic('2026-10-27T00:00:00Z') }), ctx([item('A')]))).toMatchObject({ urgency: 'UPCOMING', daysUntilDue: 3 });
    expect(evaluateRule(rule({ periodic: periodic('2026-10-01T00:00:00Z') }), ctx([item('A')]))).toMatchObject({ urgency: 'OVERDUE', suggestedQty: 4 });
    expect(evaluateRule(rule({ periodic: periodic('2026-10-27T00:00:00Z', 2) }), ctx([item('A')]))).toBeNull();
  });

  it('snoozes per rule, so another team’s rule on the same code still shows', () => {
    const mine = rule({ minStock: 5 });
    const theirs = rule({ minStock: 5, team: 'TEAM_BC' });
    const c = ctx([item('A', { available_qty: 0 })], { snoozedUntil: { [mine.id]: '2026-11-30T00:00:00Z' } });
    expect(evaluateRule(mine, c)).toBeNull();
    expect(evaluateRule(theirs, c)).not.toBeNull();
    expect(evaluateRule(rule({ minStock: 5, paused: true }), c)).toBeNull();
  });
});

describe('evaluateRule: cart and open requisitions per team', () => {
  const c = (extra: Partial<SuggestionContext>) => ctx([item('A', { available_qty: 0 })], extra);

  it('only counts cart lines and open requisitions of the same team and process', () => {
    const r = rule({ minStock: 5, processStep: 'PE' });
    expect(evaluateRule(r, c({ prepLines: [{ itemCode: 'A', team: 'TEAM_BC' }] }))?.inPrepList).toBe(false);
    expect(evaluateRule(r, c({ prepLines: [{ itemCode: 'A', team: 'TEAM_2', processStep: 'PA' }] }))?.inPrepList).toBe(false);
    expect(evaluateRule(r, c({ prepLines: [{ itemCode: 'A', team: 'TEAM_2' }] }))?.inPrepList).toBe(true);
    expect(evaluateRule(r, c({ openRequisitions: [{ itemCode: 'A', team: 'TEAM_2', processStep: 'PE' }] }))?.hasOpenRequisition).toBe(true);
    expect(evaluateRule(r, c({ openRequisitions: [{ itemCode: 'A', team: 'CP_SG' }] }))?.hasOpenRequisition).toBe(false);
  });

  it('lists the other teams that have rules for the code', () => {
    const r = rule({ minStock: 5 });
    const s = evaluateRule(r, c({ rules: [r, rule({ team: 'TEAM_BC' }), rule({ team: 'TEAM_BC' })] }));
    expect(s?.otherTeams).toEqual(['TEAM_BC']);
  });

  it('matches scopes on code and team, and on process only when both name one', () => {
    expect(sameScope({ itemCode: 'A', team: 'T' }, { itemCode: 'A', team: 'T', processStep: 'PE' })).toBe(true);
    expect(sameScope({ itemCode: 'A', team: 'T', processStep: 'PA' }, { itemCode: 'A', team: 'T', processStep: 'PE' })).toBe(false);
    expect(sameScope({ itemCode: 'A', team: 'T' }, { itemCode: 'A', team: 'U' })).toBe(false);
  });
});

describe('buildSuggestions', () => {
  it('orders overdue, out-of-stock, below-min, then upcoming and skips unknown codes', () => {
    const items = ['A', 'B', 'C', 'D'].map((x) => item(x));
    items[1].available_qty = 0;
    items[2].available_qty = 3;
    const rules = [
      rule({ itemCode: 'D', periodic: periodic('2026-10-27T00:00:00Z') }),
      rule({ itemCode: 'C', minStock: 5 }),
      rule({ itemCode: 'B', minStock: 5 }),
      rule({ itemCode: 'A', periodic: periodic('2026-09-01T00:00:00Z') }),
      rule({ itemCode: 'MISSING', minStock: 99 }),
    ];
    expect(buildSuggestions(rules, ctx(items, { rules })).map((s) => s.itemCode)).toEqual(['A', 'B', 'C', 'D']);
  });
});

describe('ruleConflicts', () => {
  it('rejects a second rule for the same code, team and process, and a second SHARED minimum', () => {
    const existing = rule({ processStep: 'PE', minStock: 5, minStockMode: 'SHARED' });
    expect(ruleConflicts(rule({ processStep: 'PE' }), [existing])[0]).toMatch(/already has a rule/);
    expect(ruleConflicts(rule({ processStep: 'PA' }), [existing])).toEqual([]);
    expect(ruleConflicts(rule({ team: 'TEAM_BC', minStock: 3, minStockMode: 'SHARED' }), [existing])[0]).toMatch(/owns the shared minimum/);
    expect(ruleConflicts(existing, [existing])).toEqual([]);
  });
});

describe('mergeCustomName', () => {
  it('joins different team names with " / " and ignores repeats', () => {
    expect(mergeCustomName(undefined, 'Air hose')).toBe('Air hose');
    expect(mergeCustomName('Air hose', 'Ong hoi 6mm')).toBe('Air hose / Ong hoi 6mm');
    expect(mergeCustomName('Air hose / Ong hoi 6mm', 'ong hoi 6mm')).toBe('Air hose / Ong hoi 6mm');
    expect(mergeCustomName('Air hose', '  ')).toBe('Air hose');
  });
});
