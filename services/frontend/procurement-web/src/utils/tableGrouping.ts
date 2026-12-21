export interface GenericHierarchyConfig<L extends string> {
  order: L[];
  enabled: L[];
}

export interface GenericHierarchySegment<L extends string> {
  level: L;
  label: string;
}

export interface GenericGroupNode<T, L extends string> {
  key: string;
  level: L;
  depth: number;
  label: string;
  segments: GenericHierarchySegment<L>[];
  count: number;
  children: GenericGroupNode<T, L>[];
  rows: T[];
}

export type FlattenedGenericItem<T, L extends string> =
  | { kind: 'group'; node: GenericGroupNode<T, L>; collapsed: boolean }
  | { kind: 'row'; row: T };

function compareLabels(a: string, b: string, unassigned: string): number {
  const au = !a || a === unassigned;
  const bu = !b || b === unassigned;
  if (au !== bu) return au ? 1 : -1;
  return a.localeCompare(b);
}

/** Merge saved order with the full level list, preserving enabled toggles and skipping hidden levels. */
export function resolveActiveLevels<L extends string>(
  allLevels: readonly L[],
  config: GenericHierarchyConfig<L>,
  hidden: ReadonlySet<L> = new Set(),
): L[] {
  const enabled = new Set(config.enabled);
  const seen = new Set<L>();
  const ordered = [...config.order, ...allLevels].filter((l) => {
    if (!allLevels.includes(l) || seen.has(l)) return false;
    seen.add(l);
    return true;
  });
  return ordered.filter((l) => enabled.has(l) && !hidden.has(l));
}

/** Build a multi-level group tree from flat rows using `getValue(row, level)`. */
export function buildGenericTree<T, L extends string>(
  rows: readonly T[],
  levels: readonly L[],
  getValue: (row: T, level: L) => string,
  unassigned = '—',
): GenericGroupNode<T, L>[] {
  if (!rows.length || !levels.length) return [];
  const build = (items: readonly T[], depth: number, prefix: string): GenericGroupNode<T, L>[] => {
    const level = levels[depth];
    const buckets = new Map<string, T[]>();
    for (const item of items) {
      const label = (getValue(item, level) || '').trim() || unassigned;
      const list = buckets.get(label);
      if (list) list.push(item);
      else buckets.set(label, [item]);
    }
    const labels = [...buckets.keys()].sort((a, b) => compareLabels(a, b, unassigned));
    return labels.map((label) => {
      const groupItems = buckets.get(label)!;
      const key = prefix ? `${prefix}\0${label}` : label;
      const isLeaf = depth === levels.length - 1;
      return {
        key,
        level,
        depth,
        label,
        segments: [{ level, label }],
        count: groupItems.length,
        children: isLeaf ? [] : build(groupItems, depth + 1, key),
        rows: isLeaf ? groupItems : [],
      };
    });
  };
  return build(rows, 0, '');
}

/** Merge single-child chains into one breadcrumb node so 1-item branches stay compact. */
export function compressGenericTree<T, L extends string>(
  nodes: readonly GenericGroupNode<T, L>[],
  depth = 0,
): GenericGroupNode<T, L>[] {
  return nodes.map((node) => {
    const segments: GenericHierarchySegment<L>[] = [{ level: node.level, label: node.label }];
    let cur = node;
    while (cur.children.length === 1 && cur.rows.length === 0) {
      cur = cur.children[0];
      segments.push({ level: cur.level, label: cur.label });
    }
    return {
      ...cur,
      depth,
      segments,
      children: compressGenericTree(cur.children, depth + 1),
    };
  });
}

/** Flatten a group tree respecting `collapsedKeys`. */
export function flattenGenericTree<T, L extends string>(
  nodes: readonly GenericGroupNode<T, L>[],
  collapsedKeys: ReadonlySet<string>,
  compress = true,
): FlattenedGenericItem<T, L>[] {
  const source = compress ? compressGenericTree(nodes) : nodes;
  const out: FlattenedGenericItem<T, L>[] = [];
  const walk = (list: readonly GenericGroupNode<T, L>[]) => {
    for (const node of list) {
      const collapsed = collapsedKeys.has(node.key);
      out.push({ kind: 'group', node, collapsed });
      if (!collapsed) {
        if (node.children.length) walk(node.children);
        else for (const row of node.rows) out.push({ kind: 'row', row });
      }
    }
  };
  walk(source);
  return out;
}
