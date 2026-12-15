import { useCallback, useMemo, useState } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { useMasterData } from '../../../context/MasterDataContext';
import { useViewState } from '../../../hooks/useViewState';
import { departmentsApi, masterApi, partToApi, teamToApi, unitToApi, type BudgetChange } from '../../../services/masterApi';
import { ApiError } from '../../../services/procurementApi';
import {
  chipCounts, entryRows, filterTree, matchesChip, matchesFind, orgTreeFromMaster,
  type OrgChip, type OrgEntryKind, type OrgNode,
} from './orgModel';
import type { OrgView } from './orgUi';
import { useRowSelection } from './useRowSelection';

/** The entry open in the drawer. */
export interface OrgTarget {
  kind: OrgEntryKind;
  key: string;
}

/** Sent for the Budget Team when saving something else: null keeps the stored one (only ADMIN changes it). */
const KEEP_BUDGET = { budget_code: null, budget_name: null };
/** The save errors as one text, or null when there were none. */
const failure = (errors: readonly { message: string }[]) => (errors.length ? errors.map((e) => e.message).join(' · ') : null);
const describe = (err: unknown): string => (err instanceof ApiError ? `${err.detail} (${err.code})` : err instanceof Error ? err.message : String(err));

/** Saving one entry: an error text, or null when it was saved. */
function useOrgSaving() {
  const { getToken } = useAuth();
  const { master, parts, units, reload, saveBatch } = useMasterData();

  /** Signed in: the Budget Team endpoint (ADMIN); offline: the browser's copy. */
  const saveBudget = useCallback(
    async (target: OrgTarget, change: BudgetChange): Promise<string | null> => {
      const token = getToken();
      const budget = { budgetCode: change.budget_code, budgetName: change.budget_name };
      try {
        if (token) {
          await masterApi.setBudget(token, `${target.kind}s`, target.key, change);
          await reload();
          return null;
        }
        const row =
          target.kind === 'team'
            ? master.teams.filter((x) => x.id === target.key).map((x) => teamToApi({ ...x, ...budget }))
            : target.kind === 'part'
              ? parts.filter((x) => x.code === target.key).map((x) => partToApi({ ...x, ...budget }))
              : units.filter((x) => x.code === target.key).map((x) => unitToApi({ ...x, ...budget }));
        return failure(await saveBatch(`${target.kind}s`, row, []));
      } catch (err) {
        return describe(err);
      }
    },
    [getToken, reload, saveBatch, master.teams, parts, units],
  );

  /** A unit's processes, or a part's when it has no unit; its Budget Team is sent as null, which keeps the stored one. */
  const saveProcesses = useCallback(
    async (target: OrgTarget, processes: string[]): Promise<string | null> => {
      return failure(
        target.kind === 'part'
          ? await saveBatch('parts', parts.filter((x) => x.code === target.key).map((x) => ({ ...partToApi({ ...x, processes }), ...KEEP_BUDGET })), [])
          : await saveBatch('units', units.filter((x) => x.code === target.key).map((x) => ({ ...unitToApi({ ...x, processes }), ...KEEP_BUDGET })), []),
      );
    },
    [saveBatch, parts, units],
  );

  /** Where an entry belongs (team: department, part: team, unit: part); its Budget Team is kept. */
  const saveParent = useCallback(
    async (target: OrgTarget, parent: string): Promise<string | null> => {
      const row =
        target.kind === 'team'
          ? master.teams.filter((x) => x.id === target.key).map((x) => ({ ...teamToApi({ ...x, deptCode: parent }), ...KEEP_BUDGET }))
          : target.kind === 'part'
            ? parts.filter((x) => x.code === target.key).map((x) => ({ ...partToApi({ ...x, team: parent }), ...KEEP_BUDGET }))
            : units.filter((x) => x.code === target.key).map((x) => ({ ...unitToApi({ ...x, part: parent }), ...KEEP_BUDGET }));
      return failure(await saveBatch(`${target.kind}s`, row, []));
    },
    [saveBatch, master.teams, parts, units],
  );

  return { saveBudget, saveProcesses, saveParent };
}

/** The name of a department code: the stored organisation first, then the EMS department list. */
function useDepartmentName() {
  const { getToken } = useAuth();
  const { departments, master, parts, units } = useMasterData();
  return useCallback(
    async (code: string): Promise<string> => {
      const key = code.trim().toUpperCase();
      if (!key) return '';
      const stored = [
        ...departments.map((d) => ({ codes: [d.code], name: d.name })),
        ...master.teams.map((x) => ({ codes: [x.departmentCode, x.code, x.id], name: x.department || x.name })),
        ...parts.map((x) => ({ codes: [x.code], name: x.department || x.name })),
        ...units.map((x) => ({ codes: [x.code], name: x.department || x.name })),
      ].find((d) => d.codes.some((c) => c?.toUpperCase() === key));
      if (stored) return stored.name;
      const token = getToken();
      if (!token) return '';
      const res = await departmentsApi.search(token, { departmentCode: key });
      return res.departments.find((d) => d.department_code.toUpperCase() === key)?.name ?? '';
    },
    [getToken, departments, master.teams, parts, units],
  );
}

/** For the entry open in the drawer: its own processes and what it may belong to. */
function useOpenEntry(target: OrgTarget | null) {
  const { departments, master, parts, units } = useMasterData();
  // Its own processes, edited in the drawer: a unit's, or a part's that has no unit (else they come from its units).
  const ownProcesses =
    target?.kind === 'unit'
      ? units.find((u) => u.code === target.key)?.processes ?? []
      : target?.kind === 'part' && !units.some((u) => u.part === target.key)
        ? parts.find((p) => p.code === target.key)?.processes
        : undefined;
  /** What the open entry may belong to: departments for a team, teams for a part, parts for a unit. */
  const parentOptions = useMemo(() => {
    if (target?.kind === 'team') return departments.map((d) => ({ value: d.code, label: d.name }));
    if (target?.kind === 'part') return master.teams.map((x) => ({ value: x.id, label: x.name }));
    if (target?.kind === 'unit') return parts.map((x) => ({ value: x.code, label: x.name }));
    return [];
  }, [target?.kind, departments, master.teams, parts]);
  return { ownProcesses, parentOptions };
}

/** Settings › Organisation: the rows, chips, find, view, selection, the open entry and saving. */
export function useOrganisation() {
  const { departments, master, parts, units, processes, sync, reload } = useMasterData();
  const [chip, setChip] = useState<OrgChip>('all');
  const [find, setFind] = useState('');
  const [view, setView] = useViewState<OrgView>('setup:org:view', 'table');
  const [target, setTarget] = useState<OrgTarget | null>(null);

  const tree = useMemo(() => orgTreeFromMaster({ departments, teams: master.teams, parts, units }), [departments, master.teams, parts, units]);
  const allRows = useMemo(() => entryRows(tree), [tree]);
  const found = useMemo(() => allRows.filter((r) => matchesFind(r.node, find)), [allRows, find]);
  const counts = useMemo(() => chipCounts(found), [found]);
  const rows = useMemo(() => found.filter((r) => matchesChip(r.node, chip)), [found, chip]);
  // A department has no chip of its own: it shows under "All" or above the entries that pass.
  const shownTree = useMemo(
    () => filterTree(tree, (n) => matchesFind(n, find) && (n.kind === 'department' ? chip === 'all' : matchesChip(n, chip))),
    [tree, find, chip],
  );
  const rowIds = useMemo(() => rows.map((r) => r.id), [rows]);
  const selection = useRowSelection(rowIds);

  const open = useCallback((node: OrgNode) => {
    if (node.kind !== 'department') setTarget({ kind: node.kind, key: node.key });
  }, []);
  const openNode = target ? allRows.find((r) => r.node.kind === target.kind && r.node.key === target.key) : undefined;

  const filtered = chip !== 'all' || find.trim() !== '';
  const reset = () => {
    setChip('all');
    setFind('');
  };

  const { saveBudget, saveProcesses, saveParent } = useOrgSaving();
  const saveOpenProcesses = (processes: string[]) => (target ? saveProcesses(target, processes) : Promise.resolve(null));
  const saveOpenBudget = (change: BudgetChange) => (target ? saveBudget(target, change) : Promise.resolve(null));
  const saveOpenParent = (parent: string) => (target ? saveParent(target, parent) : Promise.resolve(null));
  const departmentName = useDepartmentName();
  const { ownProcesses, parentOptions } = useOpenEntry(target);

  return {
    saveOpenBudget, saveOpenProcesses,
    lookups: { parentOptions, saveParent: saveOpenParent, departmentName },
    chip, setChip, find, setFind, view, setView, counts, rows, shownTree, selection,
    total: allRows.length,
    target, open, close: () => setTarget(null), openNode, ownProcesses,
    processes,
    reset: filtered ? reset : undefined,
    loading: sync.mode === 'loading',
    loadError: sync.mode === 'error' ? sync.error : null,
    reload,
  };
}
