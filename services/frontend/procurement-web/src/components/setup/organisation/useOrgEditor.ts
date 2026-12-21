import { useCallback, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { useMasterData } from '../../../context/MasterDataContext';
import { orgApi, type OrgError } from '../../../services/orgApi';
import { ApiError } from '../../../services/procurementApi';
import {
  changeCount, childLevel, draftFromServer, isChanged, localErrors, newNode, toBatch, treeLines, withEmsRows, withRemoved, withRestored,
  type EmsRow,
  type Draft, type DraftNode, type TreeLine,
} from './orgDraft';
import { applyOrgImport, type ImportRow } from './orgImport';
import type { OrgView } from './orgUi';
import { useViewState } from '../../../hooks/useViewState';
import { usePersistentState } from '../../../hooks/usePersistentState';
import { useScopeFilter } from '../ScopeFilter';
import type { GenericHierarchyConfig } from '../../../utils/tableGrouping';
import type { OrgLevel } from '../../../services/orgApi';

const EMPTY: Draft = { nodes: new Map(), stored: new Map(), deleted: new Set() };
const describe = (err: unknown): string => (err instanceof ApiError ? `${err.detail} (${err.code})` : err instanceof Error ? err.message : String(err));

/** The server's errors of a refused batch, by node key (a code is the key of a stored node). */
function errorsByKey(err: unknown, draft: Draft): Map<string, string> {
  const list = err instanceof ApiError && Array.isArray(err.body.errors) ? (err.body.errors as OrgError[]) : [];
  const keyOf = new Map([...draft.nodes.values()].map((n) => [n.code, n.key]));
  const out = new Map<string, string>();
  for (const e of list) {
    const key = keyOf.get(e.key) ?? e.key;
    out.set(key, out.has(key) ? `${out.get(key)} · ${e.message}` : e.message);
  }
  return out;
}

/** Reading the tree from the server; signed out there is nothing to show. */
function useOrgLoad() {
  const { getToken } = useAuth();
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const token = getToken();
    if (!token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setDraft(draftFromServer((await orgApi.list(token)).items));
      setLoadError(null);
    } catch (err) {
      setLoadError(describe(err));
    } finally {
      setLoading(false);
    }
  }, [getToken]);
  useEffect(() => {
    void load();
  }, [load]);
  return { draft, setDraft, loading, loadError, load };
}

let newKeys = 0;

/** Folded nodes; an added child unfolds its parent. */
function useFolding() {
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const toggle = useCallback(
    (key: string) =>
      setFolded((f) => {
        const next = new Set(f);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      }),
    [],
  );
  const unfold = useCallback((key: string) => setFolded((f) => new Set([...f].filter((k) => k !== key))), []);
  return { folded, toggle, unfold };
}

/** Changes kept on screen: edit a node, delete it with the nodes below, take a deletion back. */
function useDraftEdits(setDraft: Dispatch<SetStateAction<Draft>>) {
  const update = useCallback(
    (key: string, patch: Partial<DraftNode>) =>
      setDraft((d) => {
        const node = d.nodes.get(key);
        return node ? { ...d, nodes: new Map(d.nodes).set(key, { ...node, ...patch }) } : d;
      }),
    [setDraft],
  );

  const remove = useCallback((key: string) => setDraft((d) => withRemoved(d, key)), [setDraft]);
  const restore = useCallback((key: string) => setDraft((d) => withRestored(d, key)), [setDraft]);
  return { update, remove, restore };
}

/** New nodes: a blank one to type, EMS departments picked in the search, or the rows of an import. */
function useDraftAdds(setDraft: Dispatch<SetStateAction<Draft>>, unfold: (key: string) => void) {
  /** A new node one level below `parentKey` (a plant at the top); `code` when it is known (EMS). */
  const add = useCallback(
    (parentKey: string | null, code = '') => {
      const key = `new:${++newKeys}`;
      setDraft((d) => {
        const level = childLevel(parentKey === null ? null : d.nodes.get(parentKey)?.level ?? null);
        if (!level) return d;
        return { ...d, nodes: new Map(d.nodes).set(key, newNode(key, code, level, parentKey)) };
      });
      if (parentKey) unfold(parentKey);
    },
    [setDraft, unfold],
  );

  /** EMS departments, each at its level and below its parent, as new nodes. */
  const addFromEms = useCallback(
    (rows: readonly EmsRow[]) => setDraft((d) => withEmsRows(d, rows, (code) => `new:ems:${code}`)),
    [setDraft],
  );
  /** Rows of an import, as unsaved changes. */
  const importRows = useCallback((rows: readonly ImportRow[]) => setDraft((d) => applyOrgImport(d, rows)), [setDraft]);
  return { add, addFromEms, importRows };
}

interface SaveDeps {
  draft: Draft;
  setDraft: Dispatch<SetStateAction<Draft>>;
  load: () => Promise<void>;
  blocked: boolean;
}

/** Sending the changes in one batch; a refusal marks the rows the server names. */
function useOrgSave({ draft, setDraft, load, blocked }: SaveDeps) {
  const { getToken } = useAuth();
  const master = useMasterData();
  const [errors, setErrors] = useState<ReadonlyMap<string, string>>(new Map());
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async (): Promise<boolean> => {
    const token = getToken();
    if (!token || blocked) return false;
    setSaving(true);
    try {
      const { upserts, deletes } = toBatch(draft);
      await orgApi.save(token, upserts, deletes);
      setErrors(new Map());
      setSaveError(null);
      await load();
      await master.reload();
      return true;
    } catch (err) {
      setErrors(errorsByKey(err, draft));
      setSaveError(describe(err));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const discard = () => {
    setDraft((d) => ({ nodes: d.stored, stored: d.stored, deleted: new Set() }));
    setErrors(new Map());
    setSaveError(null);
  };
  return { errors, saveError, saving, save, discard, catalog: master.processes.map((p) => p.code) };
}

export const ORG_CHIPS = ['ALL', 'PLANT', 'DEPARTMENT', 'TEAM', 'PART', 'UNIT', 'INACTIVE', 'CHANGED'] as const;
export type OrgChip = (typeof ORG_CHIPS)[number];
export const ORG_HIERARCHY_LEVELS: readonly OrgLevel[] = ['PLANT', 'DEPARTMENT', 'TEAM', 'PART', 'UNIT'];
const DEFAULT_ORG_HIERARCHY: GenericHierarchyConfig<OrgLevel> = {
  order: [...ORG_HIERARCHY_LEVELS],
  enabled: [...ORG_HIERARCHY_LEVELS],
};

/** The levels shown in the tree, kept in the browser. */
function useOrgHierarchy() {
  const [hierarchyConfig, setHierarchyConfig] = usePersistentState<GenericHierarchyConfig<OrgLevel>>('setup:org:hierarchy:config', DEFAULT_ORG_HIERARCHY);
  const resetHierarchy = useCallback(
    () => setHierarchyConfig({ order: [...ORG_HIERARCHY_LEVELS], enabled: [...ORG_HIERARCHY_LEVELS] }),
    [setHierarchyConfig],
  );
  return { hierarchyConfig, setHierarchyConfig, resetHierarchy };
}

function matchesChip(draft: Draft, node: DraftNode, c: OrgChip): boolean {
  if (c === 'ALL') return true;
  if (c === 'INACTIVE') return !node.isActive;
  if (c === 'CHANGED') return draft.deleted.has(node.key) || isChanged(draft, node.key);
  return node.level === c;
}

/** How many of the found nodes each chip would show. */
function chipCounts(draft: Draft, flat: readonly TreeLine[]): Record<OrgChip, number> {
  const out: Record<OrgChip, number> = { ALL: flat.length, PLANT: 0, DEPARTMENT: 0, TEAM: 0, PART: 0, UNIT: 0, INACTIVE: 0, CHANGED: 0 };
  for (const { node } of flat) {
    out[node.level] += 1;
    if (!node.isActive) out.INACTIVE += 1;
    if (draft.deleted.has(node.key) || isChanged(draft, node.key)) out.CHANGED += 1;
  }
  return out;
}

/** Only the enabled levels; in the tree, the depth counts only enabled levels so the rest align. */
function enabledLevelLines(raw: readonly TreeLine[], enabled: ReadonlySet<OrgLevel>, tree: boolean): TreeLine[] {
  return raw
    .filter((l) => enabled.has(l.node.level))
    .map((l) => {
      if (!tree) return { ...l, depth: 0, hasChildren: false };
      const above = ORG_HIERARCHY_LEVELS.slice(0, ORG_HIERARCHY_LEVELS.indexOf(l.node.level));
      return { ...l, depth: above.filter((lv) => enabled.has(lv)).length, hasChildren: false };
    });
}

/** Settings › Organisation: the tree, the changes kept on screen until saved, and the save. */
export function useOrgEditor() {
  const { draft, setDraft, loading, loadError, load } = useOrgLoad();
  const { folded, toggle, unfold } = useFolding();
  const [find, setFind] = useState('');
  const [chip, setChip] = useState<OrgChip>('ALL');
  const filter = useScopeFilter();
  const { scope } = filter;
  const [view, setView] = useViewState<OrgView>('setup:org:view', 'tree');
  const { hierarchyConfig, setHierarchyConfig, resetHierarchy } = useOrgHierarchy();
  // Base lines before chip filtering, so chip counts always reflect the current search & scope.
  const baseLines = useMemo(
    () => (view === 'tree' ? treeLines(draft.nodes, folded, find, scope) : treeLines(draft.nodes, new Set(), find, scope).map((l) => ({ ...l, depth: 0, hasChildren: false }))),
    [draft.nodes, folded, find, scope, view],
  );
  const counts = useMemo(() => chipCounts(draft, treeLines(draft.nodes, new Set(), find, scope)), [draft, find, scope]);
  const lines = useMemo(() => {
    if (chip !== 'ALL') {
      return treeLines(draft.nodes, new Set(), find, scope)
        .filter((l) => matchesChip(draft, l.node, chip))
        .map((l) => ({ ...l, depth: 0, hasChildren: false }));
    }
    const enabled = new Set(hierarchyConfig.enabled);
    if (enabled.size === ORG_HIERARCHY_LEVELS.length) return baseLines;
    return enabledLevelLines(treeLines(draft.nodes, new Set(), find, scope), enabled, view === 'tree');
  }, [baseLines, chip, draft, find, scope, hierarchyConfig.enabled, view]);
  const changes = useMemo(() => changeCount(draft), [draft]);
  const problems = useMemo(() => localErrors(draft), [draft]);
  const edits = useDraftEdits(setDraft);
  const adds = useDraftAdds(setDraft, unfold);
  const saving = useOrgSave({ draft, setDraft, load, blocked: problems.size > 0 });
  return {
    draft, lines, chip, setChip, counts, view, setView, hierarchyConfig, setHierarchyConfig, resetHierarchy, changes, problems,
    loading, loadError, reload: load, find, setFind, filter, folded, toggle, ...edits, ...adds, ...saving,
  };
}

export type OrgEditor = ReturnType<typeof useOrgEditor>;
