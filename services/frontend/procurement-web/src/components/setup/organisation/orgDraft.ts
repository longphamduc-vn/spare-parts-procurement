/**
 * The organisation as edited on screen: the stored nodes plus the changes not saved yet.
 * A node keeps a stable `key` while its code is typed (new nodes); references between nodes
 * (parent, budget) use keys and become codes only in the batch sent to the server.
 */
import { ORG_LEVELS, type OrgLevel, type OrgNodeIn, type OrgNodeOut } from '../../../services/orgApi';
import type { Scope } from '../ScopeFilter';

export interface DraftNode {
  key: string;
  code: string;
  level: OrgLevel;
  parentKey: string | null;
  emsCode: string;
  /** The name EMS gives the node; "" when typed in. */
  emsName: string;
  /** Key of the node whose budget it spends (itself or one above); null: the parent's. */
  budgetKey: string | null;
  isActive: boolean;
  note: string;
  /** A team's processes in order; a part's or unit's chosen among its team's. */
  ownProcesses: string[];
  updatedBy: string;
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
        emsName: n.ems_name ?? '',
        budgetKey: n.budget_code,
        isActive: n.is_active,
        note: n.note,
        ownProcesses: n.own_processes,
        updatedBy: n.updated_by,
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

/** The department a node sits in (itself for a department); undefined above. */
export function deptOf(nodes: ReadonlyMap<string, DraftNode>, key: string): DraftNode | undefined {
  return [key, ...ancestors(nodes, key)].map((k) => nodes.get(k)).find((n) => n?.level === 'DEPARTMENT');
}

/** The plant a node sits in (itself for a plant); undefined when there is none. */
export function plantOf(nodes: ReadonlyMap<string, DraftNode>, key: string): DraftNode | undefined {
  return [key, ...ancestors(nodes, key)].map((k) => nodes.get(k)).find((n) => n?.level === 'PLANT');
}

/** Budgets a node may spend: itself and the nodes above it, then the other teams of its plant by code. */
export function budgetChoices(nodes: ReadonlyMap<string, DraftNode>, key: string): DraftNode[] {
  const chain = [key, ...ancestors(nodes, key)];
  const own = chain.map((k) => nodes.get(k)).filter((n): n is DraftNode => !!n && !!n.code);
  const plant = plantOf(nodes, key)?.key;
  const teams = [...nodes.values()]
    .filter((n) => n.level === 'TEAM' && n.code && !chain.includes(n.key) && plantOf(nodes, n.key)?.key === plant)
    .sort((a, b) => a.code.localeCompare(b.code));
  return [...own, ...teams];
}

/** Where a node may move: the nodes one level up, by code. */
export function parentChoices(nodes: ReadonlyMap<string, DraftNode>, key: string): DraftNode[] {
  const level = nodes.get(key)?.level;
  const above = level ? ORG_LEVELS[ORG_LEVELS.indexOf(level) - 1] : undefined;
  return [...nodes.values()].filter((n) => n.level === above && n.code).sort((a, b) => a.code.localeCompare(b.code));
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

/**
 * Processes a node may pick, in the team's order: a team from all, a part from its team's, a unit
 * from its part's (its team's while the part picked none).
 */
export function processChoices(nodes: ReadonlyMap<string, DraftNode>, key: string, catalog: readonly string[]): string[] {
  const node = nodes.get(key);
  if (node?.level === 'TEAM') return [...catalog];
  const team = teamOf(nodes, key)?.ownProcesses ?? [];
  const part = node?.level === 'UNIT' && node.parentKey ? nodes.get(node.parentKey) : undefined;
  return part?.level === 'PART' && part.ownProcesses.length ? team.filter((p) => part.ownProcesses.includes(p)) : team;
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
        ems_name: n.emsName,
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

/** The processes a node works on: its own, or its team's when a part or unit picked none. */
function workedProcesses(nodes: ReadonlyMap<string, DraftNode>, node: DraftNode): string[] {
  const own = shownProcesses(nodes, node.key);
  const inherits = (node.level === 'PART' || node.level === 'UNIT') && !node.ownProcesses.length;
  return inherits ? (teamOf(nodes, node.key)?.ownProcesses ?? []) : own;
}

/** Whether a node is in the team and works on the process ('' is any). */
function inScope(nodes: ReadonlyMap<string, DraftNode>, node: DraftNode, scope: Scope): boolean {
  if (scope.team && teamOf(nodes, node.key)?.code !== scope.team) return false;
  return !scope.process || workedProcesses(nodes, node).includes(scope.process);
}

/**
 * The tree as lines, folded nodes' children left out. With a find or a team / process, the nodes
 * that match and the nodes above them; a find also opens the folded nodes.
 */
export function treeLines(nodes: ReadonlyMap<string, DraftNode>, folded: ReadonlySet<string>, find: string, scope: Scope = { team: '', process: '' }): TreeLine[] {
  const text = find.trim().toUpperCase();
  const filtered = !!(text || scope.team || scope.process);
  const keep = new Set<string>();
  if (filtered) {
    for (const n of nodes.values()) {
      const found = !text || `${n.code} ${n.emsName} ${n.emsCode} ${n.note}`.toUpperCase().includes(text);
      if (found && inScope(nodes, n, scope)) [n.key, ...ancestors(nodes, n.key)].forEach((k) => keep.add(k));
    }
  }
  const lines: TreeLine[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const node of childrenOf(nodes, parent)) {
      if (filtered && !keep.has(node.key)) continue;
      const hasChildren = childrenOf(nodes, node.key).length > 0;
      lines.push({ node, depth, hasChildren });
      if (text || !folded.has(node.key)) walk(node.key, depth + 1);
    }
  };
  walk(null, 0);
  return lines;
}

/** A new node with nothing filled but where it sits. */
export function newNode(key: string, code: string, level: OrgLevel, parentKey: string | null): DraftNode {
  return {
    key, code, level, parentKey, emsCode: '', emsName: '', budgetKey: null, isActive: true, note: '', ownProcesses: [], updatedBy: '', updatedAt: null, isNew: true,
  };
}

/** An EMS department to add, as classified and corrected in the search: its level and parent. */
export interface EmsRow {
  code: string;
  name: string;
  level: OrgLevel;
  /** Code of the node one level up: on the tree, or another row; "" for a plant. */
  parentCode: string;
  processes: string[];
}

/** EMS rows added as new nodes, top level first; codes the tree has are skipped. */
export function withEmsRows(draft: Draft, rows: readonly EmsRow[], keyFor: (code: string) => string): Draft {
  const nodes = new Map(draft.nodes);
  const keyOf = new Map([...nodes.values()].map((n) => [n.code, n.key]));
  const fresh = rows.filter((r) => r.code && !keyOf.has(r.code));
  for (const r of fresh) keyOf.set(r.code, keyFor(r.code));
  for (const r of [...fresh].sort((x, y) => ORG_LEVELS.indexOf(x.level) - ORG_LEVELS.indexOf(y.level))) {
    const key = keyOf.get(r.code) as string;
    const parentKey = r.parentCode ? keyOf.get(r.parentCode) ?? null : null;
    const owns = r.level === 'TEAM' || r.level === 'PART' || r.level === 'UNIT';
    nodes.set(key, { ...newNode(key, r.code, r.level, parentKey), emsName: r.name, ownProcesses: owns ? r.processes : [] });
  }
  return { ...draft, nodes };
}

export const EXPORT_COLUMNS = [
  'level', 'code', 'emsName', 'parent', 'department', 'team', 'emsCode', 'budget', 'effectiveBudget', 'processes', 'active', 'note', 'updatedBy', 'updatedAt',
] as const;
export type ExportColumn = (typeof EXPORT_COLUMNS)[number];

/** One row per node, plant first, in tree order (deleted nodes left out). */
export function exportRows(draft: Draft): Record<ExportColumn, string>[] {
  const { nodes } = draft;
  return treeLines(nodes, new Set(), '')
    .map((l) => l.node)
    .filter((n) => !draft.deleted.has(n.key))
    .map((n) => ({
      level: n.level,
      code: n.code,
      emsName: n.emsName,
      parent: n.parentKey ? nodes.get(n.parentKey)?.code ?? '' : '',
      department: deptOf(nodes, n.key)?.code ?? '',
      team: teamOf(nodes, n.key)?.code ?? '',
      emsCode: n.emsCode,
      budget: n.budgetKey ? nodes.get(n.budgetKey)?.code ?? '' : '',
      effectiveBudget: effectiveBudget(nodes, n.key),
      processes: shownProcesses(nodes, n.key).join(', '),
      active: n.isActive ? 'Y' : 'N',
      note: n.note,
      updatedBy: n.updatedBy,
      updatedAt: n.updatedAt ? n.updatedAt.slice(0, 16).replace('T', ' ') : '',
    }));
}
