import { describe, expect, it } from 'vitest';
import {
  DEFAULT_HIERARCHY_CONFIG,
  buildHierarchyTree,
  effectiveHierarchyLevels,
  type HierarchyPath,
} from './replenishmentGrouping';

describe('custom hierarchy grouping', () => {
  it('automatically hides team and process when filtered', () => {
    expect(effectiveHierarchyLevels(DEFAULT_HIERARCHY_CONFIG, {})).toEqual([
      'team',
      'process',
      'modelProduction',
      'machine',
      'unit',
      'assembly',
    ]);
    expect(effectiveHierarchyLevels(DEFAULT_HIERARCHY_CONFIG, { teamFiltered: true })).toEqual([
      'process',
      'modelProduction',
      'machine',
      'unit',
      'assembly',
    ]);
    expect(effectiveHierarchyLevels(DEFAULT_HIERARCHY_CONFIG, { teamFiltered: true, processFiltered: true })).toEqual([
      'modelProduction',
      'machine',
      'unit',
      'assembly',
    ]);
  });

  it('respects custom order and enabled toggles without losing hidden levels', () => {
    const config = {
      order: ['machine', 'unit', 'team', 'process', 'modelProduction', 'assembly'] as const,
      enabled: ['machine', 'team', 'assembly'] as const,
    };
    const levels = effectiveHierarchyLevels({ order: [...config.order], enabled: [...config.enabled] }, { teamFiltered: true });
    expect(levels).toEqual(['machine', 'assembly']);
  });

  it('builds a tree using custom level order', () => {
    const rows: { id: string; path: HierarchyPath }[] = [
      { id: '1', path: ['Team A', 'PA', 'M1', 'BOND', 'U1', 'A1'] },
      { id: '2', path: ['Team B', 'PB', 'M2', 'BOND', 'U2', 'A2'] },
      { id: '3', path: ['Team A', 'PA', 'M1', 'CLEAN', 'U1', 'A1'] },
    ];
    const tree = buildHierarchyTree(rows, (r) => r.path, '—', ['machine', 'team']);
    expect(tree.map((n) => [n.level, n.label, n.count])).toEqual([
      ['machine', 'BOND', 2],
      ['machine', 'CLEAN', 1],
    ]);
    expect(tree[0].children.map((c) => [c.level, c.label, c.count])).toEqual([
      ['team', 'Team A', 1],
      ['team', 'Team B', 1],
    ]);
  });
});
