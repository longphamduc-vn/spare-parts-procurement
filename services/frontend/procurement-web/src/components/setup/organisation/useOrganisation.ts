import { useCallback, useMemo, useState } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { useMasterData } from '../../../context/MasterDataContext';
import { useViewState } from '../../../hooks/useViewState';
import { masterApi, partToApi, teamToApi, unitToApi, type BudgetChange } from '../../../services/masterApi';
import { ApiError } from '../../../services/procurementApi';
import type { UnitConfig } from '../../../types/masterData';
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
        const errors = await saveBatch(`${target.kind}s`, row, []);
        return errors.length ? errors.map((e) => e.message).join(' · ') : null;
      } catch (err) {
        return describe(err);
      }
    },
    [getToken, reload, saveBatch, master.teams, parts, units],
  );

  /** A unit's processes; its Budget Team is sent as null, which keeps the stored one. */
  const saveUnitProcesses = useCallback(
    async (unit: UnitConfig, processes: string[]): Promise<string | null> => {
      const errors = await saveBatch('units', [{ ...unitToApi({ ...unit, processes }), budget_code: null, budget_name: null }], []);
      return errors.length ? errors.map((e) => e.message).join(' · ') : null;
    },
    [saveBatch],
  );

  return { saveBudget, saveUnitProcesses };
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
  const openUnit = target?.kind === 'unit' ? units.find((u) => u.code === target.key) : undefined;

  const filtered = chip !== 'all' || find.trim() !== '';
  const reset = () => {
    setChip('all');
    setFind('');
  };

  const { saveBudget, saveUnitProcesses } = useOrgSaving();
  const saveOpenBudget = (change: BudgetChange) => (target ? saveBudget(target, change) : Promise.resolve(null));

  return {
    saveOpenBudget, saveUnitProcesses,
    chip, setChip, find, setFind, view, setView, counts, rows, shownTree, selection,
    total: allRows.length,
    target, open, close: () => setTarget(null), openNode, openUnit,
    processes,
    reset: filtered ? reset : undefined,
    loading: sync.mode === 'loading',
    loadError: sync.mode === 'error' ? sync.error : null,
    reload,
  };
}
