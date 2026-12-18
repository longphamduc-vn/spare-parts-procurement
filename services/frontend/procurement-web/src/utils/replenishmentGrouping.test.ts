import { describe, expect, it } from 'vitest';
import type { EmNoRecord } from '../types/equipment';
import type { LineConfig } from '../types/masterData';
import type { ReplenishmentRule } from '../types/replenishment';
import {
  buildHierarchyTree,
  flattenHierarchy,
  formatAuditDateTime,
  resolveRuleHierarchy,
} from './replenishmentGrouping';

const makeRule = (overrides: Partial<ReplenishmentRule> = {}): ReplenishmentRule => ({
  id: 'rule-1',
  itemCode: 'Q001',
  team: 'T1',
  processStep: 'PA',
  orderQty: 2,
  ownerId: 'E001',
  ownerName: 'Alice',
  createdAt: '2026-12-01T08:30:00Z',
  updatedAt: '2026-12-02T10:15:00Z',
  ...overrides,
});

const emRecords: EmNoRecord[] = [
  {
    id: 'em-1',
    emNo: 'HWBMTL21EC0101',
    factory: 'HW',
    shop: 'B',
    groupLine: 'MTL',
    floor: '2',
    line: '#201',
    process: 'PA',
    machine: 'TSA BONDER',
    unit: 'BONDING',
    assembly: 'STAGE 1',
    element: 'Heater',
    team: 'T1',
  },
];

const lines: LineConfig[] = [
  {
    id: 'Line #201',
    factoryId: 'HW',
    processes: ['PA'],
    models: ['M-PRO-1', 'M-PRO-2'],
    active: true,
  },
];

const ctx = {
  teamName: (id: string) => (id === 'T1' ? 'Tech Team 1' : id),
  emIndex: new Map(emRecords.map((r) => [r.emNo, r])),
  lines,
  anyProcessLabel: 'Any process',
  unassignedLabel: '—',
};

describe('replenishmentGrouping', () => {
  it('resolves hierarchy from explicit rule fields first', () => {
    const rule = makeRule({
      modelProduction: 'MODEL-X',
      machineName: 'CLEANER',
      ebomUnit: 'LOADING',
      ebomAssembly: 'BUFFER',
    });
    expect(resolveRuleHierarchy(rule, { team: 'T1' }, ctx)).toEqual([
      'Tech Team 1',
      'PA',
      'MODEL-X',
      'CLEANER',
      'LOADING',
      'BUFFER',
    ]);
  });

  it('derives Model Production, Machine, Unit, Assembly from EM No and line models when rule fields are empty', () => {
    const rule = makeRule({ emNo: 'HWBMTL21EC0101' });
    expect(resolveRuleHierarchy(rule, { team: 'T1' }, ctx)).toEqual([
      'Tech Team 1',
      'PA',
      'M-PRO-1, M-PRO-2',
      'TSA BONDER',
      'BONDING',
      'STAGE 1',
    ]);
  });

  it('builds 6-level tree and flattens respecting collapsed keys', () => {
    const rows = [
      { id: '1', path: ['Tech Team 1', 'PA', 'M1', 'MC1', 'U1', 'A1'] as const },
      { id: '2', path: ['Tech Team 1', 'PA', 'M1', 'MC1', 'U1', 'A2'] as const },
    ];
    const tree = buildHierarchyTree(rows, (r) => r.path, '—');
    expect(tree).toHaveLength(1);
    expect(tree[0].count).toBe(2);

    const expanded = flattenHierarchy(tree, new Set(), false);
    expect(expanded.filter((x) => x.kind === 'group')).toHaveLength(7);
    expect(expanded.filter((x) => x.kind === 'row')).toHaveLength(2);

    const compressed = flattenHierarchy(tree, new Set(), true);
    expect(compressed.filter((x) => x.kind === 'group')).toHaveLength(3);
    expect(compressed.filter((x) => x.kind === 'row')).toHaveLength(2);

    const first = compressed[0];
    expect(first.kind).toBe('group');
    if (first.kind === 'group') {
      const collapsed = flattenHierarchy(tree, new Set([first.node.key]), true);
      expect(collapsed).toHaveLength(1);
      expect(collapsed[0]).toMatchObject({ kind: 'group', collapsed: true });
    }
  });

  it('formats ISO audit timestamps as yyyy-MM-dd HH:mm', () => {
    expect(formatAuditDateTime(undefined)).toBe('—');
    const formatted = formatAuditDateTime('2026-12-01T08:30:00Z');
    expect(formatted).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  });
});
