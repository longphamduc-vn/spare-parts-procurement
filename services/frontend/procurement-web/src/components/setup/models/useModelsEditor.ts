import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { useMasterData } from '../../../context/MasterDataContext';
import { modelKey, modelsApi, type ApiModelError, type ApiProductionModel } from '../../../services/modelsApi';
import { ApiError } from '../../../services/procurementApi';
import { useRowSelection } from '../organisation/useRowSelection';
import { useProcessName } from '../processNames';
import { useScopeFilter } from '../ScopeFilter';
import {
  EMPTY_DRAFT, changeCount, chipCounts, matchesChip, matchesFind, matchesScope, modelLines, modelProblems, toBatch,
  type ModelChip, type ModelsDraft, type NewModel,
} from './modelsDraft';
import { applyModelImport, type ImportRow } from './modelsFile';

const describe = (err: unknown): string => (err instanceof ApiError ? `${err.detail} (${err.code})` : err instanceof Error ? err.message : String(err));

/** The server's errors of a refused batch, by key. */
function errorsByKey(err: unknown): Map<string, string> {
  const list = err instanceof ApiError && Array.isArray(err.body.errors) ? (err.body.errors as ApiModelError[]) : [];
  const out = new Map<string, string>();
  for (const e of list) out.set(e.key, out.has(e.key) ? `${out.get(e.key)} · ${e.message}` : e.message);
  return out;
}

/** The stored models; signed out there are none. */
function useModelList() {
  const { getToken } = useAuth();
  const [items, setItems] = useState<ApiProductionModel[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    const token = getToken();
    if (!token) return;
    setLoading(true);
    try {
      setItems((await modelsApi.list(token)).items);
      setLoadError(null);
    } catch (err) {
      setLoadError(describe(err));
    } finally {
      setLoading(false);
    }
  }, [getToken]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { items, loading, loadError, reload };
}

/** Changes kept on screen: a planned flag, a new row, a deletion, an import. */
function useModelsDraft(items: readonly ApiProductionModel[]) {
  const [draft, setDraft] = useState<ModelsDraft>(EMPTY_DRAFT);
  const seq = useRef(0);
  const nextKey = () => `new:${(seq.current += 1)}`;
  const stored = (key: string) => items.find((m) => modelKey(m.line_id, m.process_code, m.model_code) === key);
  const setPlanned = (key: string, isPlanned: boolean) =>
    setDraft((d) => {
      const add = d.added.get(key);
      if (add) return { ...d, added: new Map(d.added).set(key, { ...add, isPlanned }) };
      const edits = new Map(d.edits);
      if (stored(key)?.is_planned === isPlanned) edits.delete(key);
      else edits.set(key, isPlanned);
      return { ...d, edits };
    });
  const updateNew = (key: string, patch: Partial<NewModel>) =>
    setDraft((d) => {
      const add = d.added.get(key);
      if (!add) return d;
      // A process the new line does not run is cleared.
      return { ...d, added: new Map(d.added).set(key, { ...add, ...patch, ...(patch.line !== undefined && patch.line !== add.line ? { process: '' } : {}) }) };
    });
  const add = (seed: Partial<NewModel> = {}) =>
    setDraft((d) => ({ ...d, added: new Map([[nextKey(), { line: '', process: '', model: '', isPlanned: true, ...seed }], ...d.added]) }));
  const remove = (keys: readonly string[]) =>
    setDraft((d) => {
      const added = new Map(d.added);
      const deleted = new Set(d.deleted);
      for (const k of keys) if (!added.delete(k)) deleted.add(k);
      return { ...d, added, deleted };
    });
  const restore = (key: string) => setDraft((d) => ({ ...d, deleted: new Set([...d.deleted].filter((k) => k !== key)) }));
  const importRows = (rows: readonly ImportRow[]) => setDraft((d) => applyModelImport(d, items, rows, nextKey));
  return { draft, setDraft, setPlanned, updateNew, add, remove, restore, importRows };
}

/** Settings › Models: the production models edited in place, filtered, and saved in one batch. */
export function useModelsEditor() {
  const { getToken } = useAuth();
  const { lines: lineList, reload: reloadMaster } = useMasterData();
  const processName = useProcessName();
  const { items, loading, loadError, reload } = useModelList();
  const edits = useModelsDraft(items);
  const lineInfo = useMemo(() => new Map(lineList.map((l) => [l.id, l])), [lineList]);
  const all = useMemo(() => modelLines(items, edits.draft), [items, edits.draft]);
  const problems = useMemo(() => modelProblems(all, lineInfo), [all, lineInfo]);
  const [errors, setErrors] = useState<ReadonlyMap<string, string>>(new Map());
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [find, setFind] = useState('');
  const [chip, setChip] = useState<ModelChip>('all');
  const filter = useScopeFilter();

  const found = useMemo(() => all.filter((l) => matchesScope(l, filter.scope, lineInfo) && matchesFind(l, find, processName)), [all, filter.scope, lineInfo, find, processName]);
  const rows = useMemo(() => found.filter((l) => matchesChip(l, chip)), [found, chip]);
  const selection = useRowSelection(useMemo(() => rows.map((l) => l.key), [rows]));

  const discard = () => (edits.setDraft(EMPTY_DRAFT), setErrors(new Map()), setSaveError(null));
  /** True when saved; the lines' model lists (Equipment) are read again too. */
  const save = async (): Promise<boolean> => {
    const token = getToken();
    if (!token || problems.size) return false;
    setSaving(true);
    try {
      const { upserts, deletes } = toBatch(all);
      await modelsApi.save(token, upserts, deletes);
      edits.setDraft(EMPTY_DRAFT);
      setErrors(new Map());
      setSaveError(null);
      await Promise.all([reload(), reloadMaster()]);
      return true;
    } catch (err) {
      setErrors(errorsByKey(err));
      setSaveError(describe(err));
      return false;
    } finally {
      setSaving(false);
    }
  };
  const filtered = chip !== 'all' || find.trim() !== '' || filter.changed;

  return {
    rows, total: items.length, counts: chipCounts(found), chip, setChip, find, setFind, filter, selection, lineInfo, lineList,
    reset: filtered ? () => (setChip('all'), setFind(''), filter.reset()) : undefined,
    ...edits, discard, save, saving, changes: changeCount(edits.draft), problems, errors, saveError, loading, loadError, reload,
  };
}

export type ModelsEditor = ReturnType<typeof useModelsEditor>;
