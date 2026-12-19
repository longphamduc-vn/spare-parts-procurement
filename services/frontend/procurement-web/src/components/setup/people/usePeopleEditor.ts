import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { useProcurement } from '../../../context/ProcurementContext';
import { orgApi } from '../../../services/orgApi';
import { ApiError, personnelApi, type EmsEmployee } from '../../../services/procurementApi';
import { useRowSelection } from '../organisation/useRowSelection';
import {
  EMPTY_DRAFT, changeCount, isTeam, lineAsPerson, orgIndex, peopleLines, settle, toBatch, valuesOf, withEmsPeople,
  type OrgIndex, type PeopleDraft, type PersonLine, type PersonValues,
} from './peopleDraft';
import type { PersonnelMember } from '../../../types/personnel';
import { useScopeFilter } from '../ScopeFilter';
import { chipCounts, matchesChip, matchesFind, matchesScope, type PeopleChip } from './peopleModel';

const describe = (err: unknown): string => (err instanceof ApiError ? `${err.detail} (${err.code})` : err instanceof Error ? err.message : String(err));

/** One problem of a refused batch (422 PERSONNEL_INVALID): the person and the field to mark. */
interface BatchError {
  key: string;
  field: string | null;
  code: string;
  message: string;
}

/** The server's errors of a refused batch, by employee number. */
function errorsByKey(err: unknown): Map<string, string> {
  const list = err instanceof ApiError && Array.isArray(err.body.errors) ? (err.body.errors as BatchError[]) : [];
  const out = new Map<string, string>();
  for (const e of list) out.set(e.key, out.has(e.key) ? `${out.get(e.key)} · ${e.message}` : e.message);
  return out;
}

/** The organisation tree, for the team, part and process choices; signed out it is empty. */
function useOrgIndex() {
  const { getToken } = useAuth();
  const [org, setOrg] = useState<OrgIndex>(new Map());
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const token = getToken();
    if (!token) return;
    const ctrl = new AbortController();
    orgApi
      .list(token, ctrl.signal)
      .then((res) => setOrg(orgIndex(res.items)))
      .catch((err: unknown) => {
        if (!ctrl.signal.aborted) setError(describe(err));
      });
    return () => ctrl.abort();
  }, [getToken]);
  return { org, orgError: error };
}

/** Changes kept on screen: edit a person, delete or take a deletion back, add people from EMS. */
function useDraft(org: OrgIndex, people: readonly PersonnelMember[]) {
  const [draft, setDraft] = useState<PeopleDraft>(EMPTY_DRAFT);
  const update = useCallback(
    (key: string, patch: Partial<PersonValues>) =>
      setDraft((d) => {
        const added = d.added.get(key);
        if (added) return { ...d, added: new Map(d.added).set(key, { ...added, values: settle(org, added.values, patch) }) };
        const person = people.find((p) => p.id === key);
        if (!person) return d;
        return { ...d, edits: new Map(d.edits).set(key, settle(org, d.edits.get(key) ?? valuesOf(person), patch)) };
      }),
    [org, people],
  );
  /** A new person goes at once; a stored one is marked until the save. */
  const remove = useCallback(
    (keys: readonly string[]) =>
      setDraft((d) => {
        const added = new Map(d.added);
        const deleted = new Set(d.deleted);
        for (const k of keys) if (!added.delete(k)) deleted.add(k);
        return { ...d, added, deleted };
      }),
    [],
  );
  const restore = useCallback((key: string) => setDraft((d) => ({ ...d, deleted: new Set([...d.deleted].filter((k) => k !== key)) })), []);
  const addFromEms = useCallback(
    (employees: readonly EmsEmployee[]) => setDraft((d) => withEmsPeople(d, org, employees, new Set(people.map((p) => p.id)))),
    [org, people],
  );
  return { draft, setDraft, update, remove, restore, addFromEms };
}

/** Sending the changes in one batch; a refusal marks the rows the server names. */
function usePeopleSave(lines: readonly PersonLine[], clear: () => void) {
  const { getToken } = useAuth();
  const { reloadPersonnel } = useProcurement();
  const [errors, setErrors] = useState<ReadonlyMap<string, string>>(new Map());
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const save = async (): Promise<boolean> => {
    const token = getToken();
    if (!token) return false;
    setSaving(true);
    try {
      const { upserts, deletes } = toBatch(lines);
      await personnelApi.saveBatch(token, upserts, deletes);
      await reloadPersonnel();
      clear();
      setErrors(new Map());
      setSaveError(null);
      return true;
    } catch (err) {
      setErrors(errorsByKey(err));
      setSaveError(describe(err));
      return false;
    } finally {
      setSaving(false);
    }
  };
  const forget = () => {
    setErrors(new Map());
    setSaveError(null);
  };
  return { errors, saveError, saving, save, forget };
}

/** Settings › People: the people edited in place, the changes kept on screen until saved, and the save. */
export function usePeopleEditor() {
  const { personnelList, personnelError, reloadPersonnel } = useProcurement();
  const { org, orgError } = useOrgIndex();
  const edits = useDraft(org, personnelList);
  const all = useMemo(() => peopleLines(personnelList, edits.draft), [personnelList, edits.draft]);
  const saving = usePeopleSave(all, () => edits.setDraft(EMPTY_DRAFT));

  const [chip, setChip] = useState<PeopleChip>('all');
  const [find, setFind] = useState('');
  const placed = useCallback((code: string) => isTeam(org, code), [org]);
  const filter = useScopeFilter();
  const { scope } = filter;
  // Matched on the stored team and processes, so a row being edited stays in view; people just added from EMS too.
  const found = useMemo(() => all.filter((l) => (l.isNew || matchesScope(l.person, scope)) && matchesFind(lineAsPerson(l), find)), [all, find, scope]);
  const counts = useMemo(() => chipCounts(found.map(lineAsPerson), placed), [found, placed]);
  const rows = useMemo(() => found.filter((l) => matchesChip(lineAsPerson(l), chip, placed)), [found, chip, placed]);
  const selection = useRowSelection(useMemo(() => rows.map((l) => l.key), [rows]));
  const filtered = chip !== 'all' || find.trim() !== '' || filter.changed;

  const discard = () => {
    edits.setDraft(EMPTY_DRAFT);
    saving.forget();
  };
  return {
    org, rows, all, total: all.length, changes: changeCount(all), chip, setChip, find, setFind, filter, counts, selection,
    reset: filtered ? () => { setChip('all'); setFind(''); filter.reset(); } : undefined,
    update: edits.update, remove: edits.remove, restore: edits.restore, addFromEms: edits.addFromEms, discard,
    loadError: personnelError ?? orgError, reload: reloadPersonnel,
    errors: saving.errors, saveError: saving.saveError, saving: saving.saving, save: saving.save,
  };
}

export type PeopleEditor = ReturnType<typeof usePeopleEditor>;
