/**
 * The organisation as edited on screen: the stored nodes plus the changes not saved yet.
 * A node keeps a stable `key` while its code is typed (new nodes); references between nodes
 * (parent, budget) use keys and become codes only in the batch sent to the server.
 */
import { ORG_LEVELS, type OrgLevel, type OrgNodeIn, type OrgNodeOut } from '../../../services/orgApi';

export interface DraftNode {
  key: string;
  code: string;
  level: OrgLevel;
  parentKey: string | null;
  emsCode: string;
  /** Key of the node whose budget it spends (itself or one above); null: the parent's. */
  budgetKey: string | null;
  isActive: boolean;
  note: string;
  /** A team's processes in order; a part's or unit's chosen among its team's. */
  ownProcesses: string[];
  updatedAt: string | null;
  isNew: boolean;
}

export interface Draft {
  nodes: ReadonlyMap<string, DraftNode>;
  /** The nodes as read, by key, to tell what changed. */
  stored: ReadonlyMap<string, DraftNode>;
  /** Stored nodes marked for deletion. */
  deleted: ReadonlySet<string>;
}

export function draftFromServer(items: readonly OrgNodeOut[]): Draft {
  const nodes = new Map<string, DraftNode>(
    items.map((n) => [
      n.code,
      {
        key: n.code,
        code: n.code,
        level: n.level,
        parentKey: n.parent_code,
        emsCode: n.ems_code ?? '',
        budgetKey: n.budget_code,
        isActive: n.is_active,
        note: n.note,
        ownProcesses: n.own_processes,
        updatedAt: n.updated_at,
        isNew: false,
      },
    ]),
  );
  return { nodes, stored: nodes, deleted: new Set() };
}

/** The level below; null under a unit. */
export function childLevel(level: OrgLevel | null): OrgLevel | null {
  if (level === null) return ORG_LEVELS[0];
  return ORG_LEVELS[ORG_LEVELS.indexOf(level) + 1] ?? null;
}

/** The keys above a node, nearest first. */
export function ancestors(nodes: ReadonlyMap<string, DraftNode>, key: string): string[] {
  const out: string[] = [];
  let parent = nodes.get(key)?.parentKey ?? null;
  while (parent !== null && !out.includes(parent)) {
    out.push(parent);
    parent = nodes.get(parent)?.parentKey ?? null;
  }
  return out;
}

/** The team a node sits in (itself for a team); undefined above team level. */
export function teamOf(nodes: ReadonlyMap<string, DraftNode>, key: string): DraftNode | undefined {
  return [key, ...ancestors(nodes, key)].map((k) => nodes.get(k)).find((n) => n?.level === 'TEAM');
}

export function childrenOf(nodes: ReadonlyMap<string, DraftNode>, key: string | null): DraftNode[] {
  return [...nodes.values()].filter((n) => n.parentKey === key).sort((a, b) => a.code.localeCompare(b.code));
}

/** A node and every node below it. */
export function subtree(nodes: ReadonlyMap<string, DraftNode>, key: string): string[] {
  return [key, ...childrenOf(nodes, key).flatMap((c) => subtree(nodes, c.key))];
}

/** A node deleted with the nodes below it: new ones go at once, stored ones are marked until the save. */
export function withRemoved(draft: Draft, key: string): Draft {
  const nodes = new Map(draft.nodes);
  const deleted = new Set(draft.deleted);
  for (const k of subtree(draft.nodes, key)) {
    if (draft.stored.has(k)) deleted.add(k);
    else nodes.delete(k);
  }
  return { ...draft, nodes, deleted };
}

/** A deletion taken back, with the nodes above it. */
export function withRestored(draft: Draft, key: string): Draft {
  const deleted = new Set(draft.deleted);
  for (const k of [key, ...ancestors(draft.nodes, key)]) deleted.delete(k);
  return { ...draft, deleted };
}

/** Processes a part or unit may pick: its team's, in the team's order; a team picks from all. */
export function processChoices(nodes: ReadonlyMap<string, DraftNode>, key: string, catalog: readonly string[]): string[] {
  const node = nodes.get(key);
  if (node?.level === 'TEAM') return [...catalog];
  return teamOf(nodes, key)?.ownProcesses ?? [];
}

/** The processes shown for a node: a team's own; a part's or unit's in the team's order; above: its teams'. */
export function shownProcesses(nodes: ReadonlyMap<string, DraftNode>, key: string): string[] {
  const node = nodes.get(key);
  if (!node) return [];
  if (node.level === 'TEAM') return node.ownProcesses;
  if (node.level === 'PART' || node.level === 'UNIT') {
    const order = teamOf(nodes, key)?.ownProcesses ?? [];
    return order.filter((p) => node.ownProcesses.includes(p));
  }
  const teams = subtree(nodes, key).map((k) => nodes.get(k)).filter((n) => n?.level === 'TEAM');
  return [...new Set(teams.flatMap((t) => t?.ownProcesses ?? []))];
}

/** The code of the budget a node spends: the first budget up the tree, else its team. */
export function effectiveBudget(nodes: ReadonlyMap<string, DraftNode>, key: string): string {
  const owner = [key, ...ancestors(nodes, key)].map((k) => nodes.get(k)?.budgetKey).find((b) => b);
  return (owner && nodes.get(owner)?.code) || teamOf(nodes, key)?.code || '';
}

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/** A new node, or one that differs from the stored node. */
export function isChanged(draft: Draft, key: string): boolean {
  const node = draft.nodes.get(key);
  const was = draft.stored.get(key);
  if (!node || !was) return !!node;
  return (
    node.parentKey !== was.parentKey || node.emsCode !== was.emsCode || node.budgetKey !== was.budgetKey ||
    node.isActive !== was.isActive || node.note !== was.note || !sameList(node.ownProcesses, was.ownProcesses)
  );
}

export function changeCount(draft: Draft): number {
  return [...draft.nodes.keys()].filter((k) => isChanged(draft, k)).length + draft.deleted.size;
}

const codeOf = (nodes: ReadonlyMap<string, DraftNode>, key: string | null) => (key === null ? null : nodes.get(key)?.code ?? key);

/** The batch for the server: new and changed nodes, then the stored codes to delete. */
export function toBatch(draft: Draft): { upserts: OrgNodeIn[]; deletes: string[] } {
  const { nodes, stored } = draft;
  const upserts = [...nodes.values()]
    .filter((n) => !draft.deleted.has(n.key) && isChanged(draft, n.key))
    .map((n): OrgNodeIn => {
      const was = stored.get(n.key);
      return {
        code: n.code,
        level: n.level,
        parent_code: codeOf(nodes, n.parentKey),
        ems_code: n.emsCode || null,
        budget_code: codeOf(nodes, n.budgetKey),
        is_active: n.isActive,
        note: n.note,
        ...(!was || !sameList(n.ownProcesses, was.ownProcesses) ? { processes: n.ownProcesses } : {}),
        ...(was ? { updated_at: n.updatedAt } : {}),
      };
    });
  return { upserts, deletes: [...draft.deleted].map((k) => stored.get(k)?.code ?? k) };
}

/** Problems found before sending: a new node needs a code no other node has. */
export function localErrors(draft: Draft): Map<string, string> {
  const errors = new Map<string, string>();
  const seen = new Map<string, number>();
  for (const n of draft.nodes.values()) seen.set(n.code, (seen.get(n.code) ?? 0) + 1);
  for (const n of draft.nodes.values()) {
    if (!n.isNew) continue;
    if (!n.code) errors.set(n.key, 'CODE_REQUIRED');
    else if ((seen.get(n.code) ?? 0) > 1) errors.set(n.key, 'CODE_TAKEN');
  }
  return errors;
}

export interface TreeLine {
  node: DraftNode;
  depth: number;
  hasChildren: boolean;
}

/** The tree as lines, folded nodes' children left out; with a find, the matches and the nodes above them. */
export function treeLines(nodes: ReadonlyMap<string, DraftNode>, folded: ReadonlySet<string>, find: string): TreeLine[] {
  const text = find.trim().toUpperCase();
  const keep = new Set<string>();
  if (text) {
    for (const n of nodes.values()) {
      if (`${n.code} ${n.emsCode} ${n.note}`.toUpperCase().includes(text)) [n.key, ...ancestors(nodes, n.key)].forEach((k) => keep.add(k));
    }
  }
  const lines: TreeLine[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const node of childrenOf(nodes, parent)) {
      if (text && !keep.has(node.key)) continue;
      const hasChildren = childrenOf(nodes, node.key).length > 0;
      lines.push({ node, depth, hasChildren });
      if (text || !folded.has(node.key)) walk(node.key, depth + 1);
    }
  };
  walk(null, 0);
  return lines;
}
