import type { EmNoRecord } from '../types/equipment';
import type { LineConfig } from '../types/masterData';
import type { ReplenishmentRule } from '../types/replenishment';
import { normalizeEmNo } from './masterData';

export type HierarchyLevel = 'team' | 'process' | 'modelProduction' | 'machine' | 'unit' | 'assembly';

export const HIERARCHY_LEVELS: readonly HierarchyLevel[] = [
  'team',
  'process',
  'modelProduction',
  'machine',
  'unit',
  'assembly',
];

export type HierarchyPath = readonly [string, string, string, string, string, string];

export interface HierarchyConfig {
  /** Display order of all 6 levels. */
  order: HierarchyLevel[];
  /** Levels the user turned on (order is read from `order`). */
  enabled: HierarchyLevel[];
}

export const HIERARCHY_STORAGE_KEY = 'ops_procurement_hierarchy_v1';

export const DEFAULT_HIERARCHY_CONFIG: HierarchyConfig = {
  order: [...HIERARCHY_LEVELS],
  enabled: [...HIERARCHY_LEVELS],
};

/**
 * Levels actually used to build the tree: respects the user's order and toggles, and
 * automatically hides `team` / `process` when filtered to a single value.
 */
export function effectiveHierarchyLevels(
  config: HierarchyConfig,
  filters: { teamFiltered?: boolean; processFiltered?: boolean } = {},
): HierarchyLevel[] {
  const enabled = new Set(config.enabled);
  const seen = new Set<HierarchyLevel>();
  const merged = [...config.order, ...HIERARCHY_LEVELS].filter((lvl) => {
    if (seen.has(lvl)) return false;
    seen.add(lvl);
    return true;
  });
  return merged.filter((lvl) => {
    if (!enabled.has(lvl)) return false;
    if (lvl === 'team' && filters.teamFiltered) return false;
    if (lvl === 'process' && filters.processFiltered) return false;
    return true;
  });
}

export interface HierarchyLookupContext {
  teamName: (id: string) => string;
  emIndex: ReadonlyMap<string, EmNoRecord>;
  lines: readonly LineConfig[];
  anyProcessLabel: string;
  unassignedLabel: string;
}

/** Resolve the 6-level hierarchy path (Team > Process > Model Production > Machine > Unit > Assembly) for a rule. */
export function resolveRuleHierarchy(
  rule: ReplenishmentRule | undefined,
  fallback: { team: string; processStep?: string },
  ctx: HierarchyLookupContext,
): HierarchyPath {
  const teamId = rule?.team ?? fallback.team;
  const team = ctx.teamName(teamId) || teamId || ctx.unassignedLabel;
  const process = (rule?.processStep ?? fallback.processStep) || ctx.anyProcessLabel;
  const emRec = rule?.emNo ? ctx.emIndex.get(normalizeEmNo(rule.emNo)) : undefined;

  let modelProduction = rule?.modelProduction?.trim() || '';
  if (!modelProduction && emRec?.line) {
    const lineCfg = ctx.lines.find((l) => l.id === emRec.line || l.id.endsWith(emRec.line));
    if (lineCfg?.models?.length) {
      modelProduction = lineCfg.models.join(', ');
    }
  }

  const machine = rule?.machineName?.trim() || emRec?.machine || ctx.unassignedLabel;
  const unit = rule?.ebomUnit?.trim() || emRec?.unit || ctx.unassignedLabel;
  const assembly = rule?.ebomAssembly?.trim() || emRec?.assembly || ctx.unassignedLabel;

  return [
    team,
    process,
    modelProduction || ctx.unassignedLabel,
    machine,
    unit,
    assembly,
  ];
}

export interface HierarchySegment {
  level: HierarchyLevel;
  label: string;
}

export interface HierarchyGroupNode<T> {
  key: string;
  level: HierarchyLevel;
  depth: number;
  label: string;
  /** When single-child levels are merged, holds the full chain of segments for this header row. */
  segments?: HierarchySegment[];
  count: number;
  children: HierarchyGroupNode<T>[];
  rows: T[];
}

export type FlattenedHierarchyItem<T> =
  | { kind: 'group'; node: HierarchyGroupNode<T>; collapsed: boolean }
  | { kind: 'row'; row: T };

function compareGroupLabels(a: string, b: string, unassignedLabel: string): number {
  const aUnassigned = !a || a === unassignedLabel;
  const bUnassigned = !b || b === unassignedLabel;
  if (aUnassigned !== bUnassigned) return aUnassigned ? 1 : -1;
  return a.localeCompare(b);
}

/** Build a hierarchy tree from rows following `levels` (defaults to all 6 levels), sorting groups alphabetically (unassigned last). */
export function buildHierarchyTree<T>(
  rows: readonly T[],
  getPath: (row: T) => HierarchyPath,
  unassignedLabel = '—',
  levels: readonly HierarchyLevel[] = HIERARCHY_LEVELS,
): HierarchyGroupNode<T>[] {
  if (rows.length === 0 || levels.length === 0) return [];
  const levelIndex = levels.map((lvl) => HIERARCHY_LEVELS.indexOf(lvl));
  const buildLevel = (items: readonly T[], depth: number, prefix: string): HierarchyGroupNode<T>[] => {
    const level = levels[depth];
    const pathIdx = levelIndex[depth];
    const buckets = new Map<string, T[]>();
    for (const item of items) {
      const label = getPath(item)[pathIdx] || unassignedLabel;
      const list = buckets.get(label);
      if (list) list.push(item);
      else buckets.set(label, [item]);
    }
    const labels = [...buckets.keys()].sort((a, b) => compareGroupLabels(a, b, unassignedLabel));
    return labels.map((label) => {
      const groupItems = buckets.get(label)!;
      const key = prefix ? `${prefix}\0${label}` : label;
      const isLeaf = depth === levels.length - 1;
      return {
        key,
        level,
        depth,
        label,
        count: groupItems.length,
        children: isLeaf ? [] : buildLevel(groupItems, depth + 1, key),
        rows: isLeaf ? groupItems : [],
      };
    });
  };

  return buildLevel(rows, 0, '');
}

/** Merge single-child chains into a single breadcrumb node so 1-item branches don't render 6 stacked header rows. */
export function compressHierarchyTree<T>(
  nodes: readonly HierarchyGroupNode<T>[],
  depth = 0,
): HierarchyGroupNode<T>[] {
  return nodes.map((node) => {
    const segments: HierarchySegment[] = [{ level: node.level, label: node.label }];
    let cur = node;
    while (cur.children.length === 1 && cur.rows.length === 0) {
      cur = cur.children[0];
      segments.push({ level: cur.level, label: cur.label });
    }
    return {
      ...cur,
      depth,
      segments,
      children: compressHierarchyTree(cur.children, depth + 1),
    };
  });
}

/** Flatten a hierarchy tree respecting `collapsedKeys`. */
export function flattenHierarchy<T>(
  nodes: readonly HierarchyGroupNode<T>[],
  collapsedKeys: ReadonlySet<string>,
  compress = true,
): FlattenedHierarchyItem<T>[] {
  const source = compress ? compressHierarchyTree(nodes) : nodes;
  const out: FlattenedHierarchyItem<T>[] = [];
  const walk = (list: readonly HierarchyGroupNode<T>[]) => {
    for (const node of list) {
      const collapsed = collapsedKeys.has(node.key);
      out.push({ kind: 'group', node, collapsed });
      if (!collapsed) {
        if (node.children.length > 0) walk(node.children);
        else for (const row of node.rows) out.push({ kind: 'row', row });
      }
    }
  };
  walk(source);
  return out;
}

/** Collect all group keys in a tree (for Collapse All). */
export function collectGroupKeys<T>(nodes: readonly HierarchyGroupNode<T>[]): string[] {
  const keys: string[] = [];
  const walk = (list: readonly HierarchyGroupNode<T>[]) => {
    for (const node of list) {
      keys.push(node.key);
      if (node.children.length > 0) walk(node.children);
    }
  };
  walk(nodes);
  return keys;
}

/** Format an ISO timestamp as `yyyy-MM-dd HH:mm` (or `—` if missing/invalid). */
export function formatAuditDateTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16).replace('T', ' ');
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
