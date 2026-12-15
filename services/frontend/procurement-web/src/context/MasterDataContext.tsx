import { orgIntegrity } from '../utils/orgMap';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { ApiError } from '../services/procurementApi';
import {
  ApiRow,
  MasterError,
  MasterKind,
  emNoFromApi,
  emNoToApi,
  lineFromApi,
  lineToApi,
  masterApi,
  processFromApi,
  partFromApi,
  unitFromApi,
  processToApi,
  rowKey,
  departmentFromApi,
  teamFromApi,
  teamToApi,
} from '../services/masterApi';
import { useProcurement } from './ProcurementContext';
import { usePersistentState } from '../hooks/usePersistentState';
import type { EmNoRecord } from '../types/equipment';
import type { DepartmentConfig, LineConfig, PartConfig, ProcessConfig, UnitConfig } from '../types/masterData';
import type { TeamConfig } from '../types/personnel';
import { offlineData } from '../data/offlineData';
import {
  migrateProcessNames,
  IntegrityIssue,
  LinkScope,
  MasterData,
  MasterUsage,
  emNoOptions as filterEmNos,
  indexEmNos,
  linkIssues as checkLinks,
  linkProblems as findLinkProblems,
  LinkField,
  masterIntegrity,
  masterUsage,
  normalizeEmNo,
  sortProcesses,
  teamLines as linesOfTeam,
  teamProcesses as processesOfTeam,
} from '../utils/masterData';

/**
 * Where the master data lives. `server`: procurement-api (signed in); every change is saved there
 * and the browser keeps a copy. `local`: the browser only (no session: tests, login switched off).
 */
export interface MasterSync {
  mode: 'local' | 'loading' | 'server' | 'error';
  /** Last failure (load or save), for the banner. */
  error: string | null;
  /** Cells of the last rejected batch. */
  problems: MasterError[];
  saving: boolean;
}

/**
 * Master data from Settings (processes, lines, teams, EM Nos) in one place,
 * with the links between them. Teams and EM Nos are stored by ProcurementContext;
 * processes and lines are stored here. Signed in, all four come from procurement-api
 * (docs/data-grid-plan.md, step 3).
 */
interface MasterDataContextValue {
  sync: MasterSync;
  /** Read everything again from procurement-api. */
  reload: () => Promise<void>;
  removeTeam: (id: string) => void;
  /**
   * Save a batch from an Excel-like grid (rows in the API's shape, keys to delete), all or
   * nothing. Resolves with the problems to mark (empty: saved). Without a session the batch
   * changes this browser's copy only.
   */
  saveBatch: (kind: MasterKind, upserts: ApiRow[], deletes: string[]) => Promise<MasterError[]>;
  /** Departments of the company (Tech Team 1, Purchase Team, ...): ADMIN keeps them. */
  departments: DepartmentConfig[];
  /** Parts of the teams and units of the parts (EMS: Team > Part > Unit). */
  parts: PartConfig[];
  units: UnitConfig[];
  master: MasterData;
  processes: ProcessConfig[];
  activeProcessCodes: string[];
  upsertProcess: (p: ProcessConfig) => void;
  removeProcess: (code: string) => void;
  lines: LineConfig[];
  activeLineIds: string[];
  upsertLine: (l: LineConfig) => void;
  removeLine: (id: string) => void;
  upsertTeam: (t: TeamConfig) => void;
  /** Insert or update EM Nos (matched by EM No). */
  saveEmNos: (records: (Omit<EmNoRecord, 'id'> & { id?: string })[]) => { added: number; updated: number };
  removeEmNos: (ids: string[]) => void;
  emIndex: Map<string, EmNoRecord>;
  usage: MasterUsage;
  integrity: IntegrityIssue[];
  teamProcesses: (teamId?: string) => ProcessConfig[];
  teamLines: (teamId?: string, process?: string) => LineConfig[];
  emNoOptions: (filter: { process?: string; lines?: readonly string[] }) => EmNoRecord[];
  linkIssues: (scope: LinkScope) => string[];
  linkProblems: (scope: LinkScope) => { field: LinkField; message: string }[];
}

const MASTER_KINDS = ['departments', 'processes', 'teams', 'parts', 'units', 'lines', 'em-nos'] as const;

const MasterDataContext = createContext<MasterDataContextValue | undefined>(undefined);

export const MasterDataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { teamsList, updateTeamsList, emNoList, addEmNo, updateEmNo, deleteEmNo, importEmNoRecords, replaceEmNoList, personnelList } = useProcurement();
  const { session, getToken } = useAuth();
  const serverToken = session ? getToken() : null;
  const [storedProcesses, setProcesses] = usePersistentState<ProcessConfig[]>('ops_procurement_processes_v1', () => offlineData().processes);
  const [lines, setLines] = usePersistentState<LineConfig[]>('ops_procurement_lines_v1', () => offlineData().lines);
  const [parts, setParts] = usePersistentState<PartConfig[]>('ops_procurement_parts_v1', () => offlineData().parts);
  const [units, setUnits] = usePersistentState<UnitConfig[]>('ops_procurement_units_v1', () => offlineData().units);
  const [departments, setDepartments] = usePersistentState<DepartmentConfig[]>('ops_procurement_departments_v1', () => []);
  const processes = useMemo(() => sortProcesses(migrateProcessNames(storedProcesses)), [storedProcesses]);

  // --- procurement-api -------------------------------------------------------------------
  const [sync, setSync] = useState<MasterSync>({ mode: serverToken ? 'loading' : 'local', error: null, problems: [], saving: false });
  /** updated_at of each stored row, sent back with a change to catch concurrent edits. */
  const stamps = useRef<Record<MasterKind, Map<string, string | null>>>({
    departments: new Map(),
    processes: new Map(),
    parts: new Map(),
    units: new Map(),
    lines: new Map(),
    teams: new Map(),
    'em-nos': new Map(),
  });

  const apply = useCallback(
    (kind: MasterKind, items: ApiRow[]) => {
      stamps.current[kind] = new Map(items.map((r) => [rowKey[kind](r), r.updated_at ?? null]));
      if (kind === 'departments') setDepartments(items.map(departmentFromApi));
      else if (kind === 'processes') setProcesses(items.map(processFromApi));
      else if (kind === 'lines') setLines(items.map(lineFromApi));
      else if (kind === 'parts') setParts(items.map(partFromApi));
      else if (kind === 'units') setUnits(items.map(unitFromApi));
      else if (kind === 'teams') updateTeamsList(items.map(teamFromApi));
      else replaceEmNoList(items.map(emNoFromApi));
    },
    [setDepartments, setProcesses, setLines, setParts, setUnits, updateTeamsList, replaceEmNoList],
  );

  const loadKind = useCallback(
    async (kind: MasterKind) => {
      if (!serverToken) return;
      apply(kind, (await masterApi.list(serverToken, kind)).items);
    },
    [serverToken, apply],
  );

  const reload = useCallback(async () => {
    if (!serverToken) return;
    try {
      const results = await Promise.all(MASTER_KINDS.map((k) => masterApi.list(serverToken, k)));
      // Apply all 7 datasets synchronously so React 18 batches them into one render cycle.
      MASTER_KINDS.forEach((k, idx) => apply(k, results[idx].items));
      setSync((s) => ({ ...s, mode: 'server', error: null, problems: [] }));
    } catch (err) {
      // Signed in, the server is the only source: the browser's earlier copy would show rows that may
      // be gone from the database, so the lists are emptied and the error is shown instead.
      MASTER_KINDS.forEach((k) => apply(k, []));
      setSync((s) => ({ ...s, mode: 'error', error: describe(err), problems: [] }));
    }
  }, [serverToken, apply]);

  useEffect(() => {
    void reload();
  }, [reload]);

  /** Save one batch; the kind is read again afterwards (stamps), or after a failure (undo). */
  const persist = useCallback(
    async (kind: MasterKind, upserts: ApiRow[], deletes: string[] = []) => {
      if (!serverToken) return;
      setSync((s) => ({ ...s, saving: true }));
      const stamped = upserts.map((r) => ({ ...r, updated_at: stamps.current[kind].get(rowKey[kind](r)) ?? null }));
      try {
        await masterApi.save(serverToken, kind, stamped, deletes);
        setSync((s) => ({ ...s, saving: false, error: null, problems: [] }));
      } catch (err) {
        const problems = err instanceof ApiError && Array.isArray(err.body.errors) ? (err.body.errors as MasterError[]) : [];
        setSync((s) => ({ ...s, saving: false, error: describe(err), problems }));
      }
      try {
        await loadKind(kind);
      } catch (err) {
        setSync((s) => ({ ...s, mode: 'error', error: describe(err) }));
      }
    },
    [serverToken, loadKind],
  );

  const saveBatch = useCallback(
    async (kind: MasterKind, upserts: ApiRow[], deletes: string[]): Promise<MasterError[]> => {
      if (!serverToken) {
        const merge = <V,>(prev: V[], key: (v: V) => string, fresh: V[]) => {
          const gone = new Set([...deletes, ...fresh.map(key)]);
          return [...prev.filter((v) => !gone.has(key(v))), ...fresh];
        };
        if (kind === 'departments') setDepartments((prev) => merge(prev, (d) => d.code, upserts.map(departmentFromApi)));
        else if (kind === 'processes') setProcesses((prev) => merge(prev, (p) => p.code, upserts.map(processFromApi)));
        else if (kind === 'lines') setLines((prev) => merge(prev, (l) => l.id, upserts.map(lineFromApi)));
        else if (kind === 'parts') setParts((prev) => merge(prev, (p) => p.code, upserts.map(partFromApi)));
        else if (kind === 'units') setUnits((prev) => merge(prev, (u) => u.code, upserts.map(unitFromApi)));
        else if (kind === 'teams') updateTeamsList(merge(teamsList, (t) => t.id, upserts.map(teamFromApi)));
        else replaceEmNoList(merge(emNoList, (e) => e.emNo, upserts.map(emNoFromApi)));
        return [];
      }
      setSync((s) => ({ ...s, saving: true }));
      const stamped = upserts.map((r) => ({ ...r, updated_at: stamps.current[kind].get(rowKey[kind](r)) ?? null }));
      let problems: MasterError[] = [];
      try {
        await masterApi.save(serverToken, kind, stamped, deletes);
      } catch (err) {
        problems =
          err instanceof ApiError && Array.isArray(err.body.errors)
            ? (err.body.errors as MasterError[])
            : [{ key: '', field: null, code: err instanceof ApiError ? err.code : 'ERROR', message: describe(err) }];
      }
      setSync((s) => ({ ...s, saving: false, error: null, problems: [] }));
      if (problems.length === 0) {
        try {
          await loadKind(kind);
        } catch (err) {
          setSync((s) => ({ ...s, mode: 'error', error: describe(err) }));
        }
      }
      return problems;
    },
    [serverToken, setDepartments, setProcesses, setLines, setParts, setUnits, updateTeamsList, replaceEmNoList, teamsList, emNoList, loadKind],
  );

  const master: MasterData = useMemo(() => ({ processes, lines, teams: teamsList, emNos: emNoList }), [processes, lines, teamsList, emNoList]);
  const emIndex = useMemo(() => indexEmNos(emNoList), [emNoList]);
  const usage = useMemo(() => masterUsage(master), [master]);
  // Master tables, then the organisation tree and the people placed in it.
  const integrity = useMemo<IntegrityIssue[]>(
    () => [...masterIntegrity(master), ...orgIntegrity({ teams: teamsList, parts, units }, personnelList)],
    [master, teamsList, parts, units, personnelList],
  );

  // Changes show at once; signed in, they are saved on procurement-api too.
  const upsertProcess = useCallback(
    (p: ProcessConfig) => {
      setProcesses((prev) => (prev.some((x) => x.code === p.code) ? prev.map((x) => (x.code === p.code ? p : x)) : [...prev, p]));
      void persist('processes', [processToApi(p)]);
    },
    [setProcesses, persist],
  );
  const removeProcess = useCallback(
    (code: string) => {
      setProcesses((prev) => prev.filter((x) => x.code !== code));
      void persist('processes', [], [code]);
    },
    [setProcesses, persist],
  );
  const upsertLine = useCallback(
    (l: LineConfig) => {
      setLines((prev) => (prev.some((x) => x.id === l.id) ? prev.map((x) => (x.id === l.id ? l : x)) : [...prev, l]));
      void persist('lines', [lineToApi(l)]);
    },
    [setLines, persist],
  );
  const removeLine = useCallback(
    (id: string) => {
      setLines((prev) => prev.filter((x) => x.id !== id));
      void persist('lines', [], [id]);
    },
    [setLines, persist],
  );
  const upsertTeam = useCallback(
    (t: TeamConfig) => {
      updateTeamsList(teamsList.some((x) => x.id === t.id) ? teamsList.map((x) => (x.id === t.id ? t : x)) : [...teamsList, t]);
      void persist('teams', [teamToApi(t)]);
    },
    [teamsList, updateTeamsList, persist],
  );
  const removeTeam = useCallback(
    (id: string) => {
      updateTeamsList(teamsList.filter((x) => x.id !== id));
      void persist('teams', [], [id]);
    },
    [teamsList, updateTeamsList, persist],
  );

  const saveEmNos = useCallback<MasterDataContextValue['saveEmNos']>(
    (records) => {
      let updated = 0;
      const fresh: Omit<EmNoRecord, 'id'>[] = [];
      for (const r of records) {
        const em = normalizeEmNo(r.emNo);
        const prev = r.id ? emNoList.find((x) => x.id === r.id) : emIndex.get(em);
        if (prev) {
          updateEmNo(prev.id, { ...r, id: prev.id, emNo: em });
          updated++;
        } else {
          const { id: _ignored, ...rest } = r;
          void _ignored;
          fresh.push({ ...rest, emNo: em });
        }
      }
      if (fresh.length === 1) addEmNo(fresh[0]);
      else if (fresh.length) importEmNoRecords(fresh);
      void persist('em-nos', records.map((r) => emNoToApi({ ...r, emNo: normalizeEmNo(r.emNo) })));
      return { added: fresh.length, updated };
    },
    [emNoList, emIndex, updateEmNo, addEmNo, importEmNoRecords, persist],
  );
  const removeEmNos = useCallback(
    (ids: string[]) => {
      const emNos = ids.map((id) => emNoList.find((x) => x.id === id)?.emNo).filter((x): x is string => !!x);
      ids.forEach((id) => deleteEmNo(id));
      void persist('em-nos', [], emNos);
    },
    [deleteEmNo, emNoList, persist],
  );

  const value = useMemo<MasterDataContextValue>(
    () => ({
      sync,
      reload,
      removeTeam,
      saveBatch,
      departments,
      parts,
      units,
      master,
      processes,
      activeProcessCodes: processes.filter((p) => p.active).map((p) => p.code),
      upsertProcess,
      removeProcess,
      lines,
      activeLineIds: lines.filter((l) => l.active).map((l) => l.id),
      upsertLine,
      removeLine,
      upsertTeam,
      saveEmNos,
      removeEmNos,
      emIndex,
      usage,
      integrity,
      teamProcesses: (teamId) => processesOfTeam(master, teamId),
      teamLines: (teamId, process) => linesOfTeam(master, teamId, process),
      emNoOptions: (filter) => filterEmNos(emNoList, filter),
      linkIssues: (scope) => checkLinks(scope, master, emIndex),
      linkProblems: (scope) => findLinkProblems(scope, master, emIndex),
    }),
    [sync, reload, removeTeam, saveBatch, departments, parts, units, master, processes, lines, upsertProcess, removeProcess, upsertLine, removeLine, upsertTeam, saveEmNos, removeEmNos, emIndex, usage, integrity, emNoList],
  );

  return <MasterDataContext.Provider value={value}>{children}</MasterDataContext.Provider>;
};

export function useMasterData(): MasterDataContextValue {
  const ctx = useContext(MasterDataContext);
  if (!ctx) throw new Error('useMasterData must be used inside MasterDataProvider');
  return ctx;
}

function describe(err: unknown): string {
  if (err instanceof ApiError) {
    const errors = Array.isArray(err.body.errors) ? (err.body.errors as MasterError[]) : [];
    const first = errors.slice(0, 3).map((e) => (e.key ? `${e.key}: ${e.message}` : e.message));
    return [`${err.detail} (${err.code})`, ...first].join(' · ');
  }
  return String(err);
}
