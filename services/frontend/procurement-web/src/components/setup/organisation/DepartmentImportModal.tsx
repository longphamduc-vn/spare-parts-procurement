import React, { useCallback, useMemo, useState } from 'react';
import { CloudDownload, Loader2, Search, X } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useMasterData } from '../../../context/MasterDataContext';
import { ApiError } from '../../../services/procurementApi';
import { departmentsApi, partToApi, teamToApi, unitToApi, type EmsDepartment, type MasterError } from '../../../services/masterApi';
import { classifyDepartments, type DepartmentRow } from '../../../utils/departments';
import type { TeamConfig } from '../../../types/personnel';
import { DataGrid } from '../../grid/DataGrid';
import type { GridChanges, GridColumn, GridSaveError } from '../../grid/types';
import { teamIdFromCode } from '../masterUi';

const input =
  'w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 outline-none focus:border-blue-500';
const label = 'text-[10px] font-bold uppercase text-slate-500 block mb-1 dark:text-slate-400';

const LEVELS = ['TEAM', 'PART', 'UNIT'] as const;
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
const text = (v: unknown) => String(v ?? '').trim();
const upper = (v: unknown) => text(v).toUpperCase();

/**
 * Load teams, parts and units from the EMS department list (Team › Part › Unit).
 * Search by department code and/or name; ops-workflow also returns the budget department
 * (the parent part) of every unit found. The Parent Code of a part is its team, of a unit its part.
 */
export const DepartmentImportModal: React.FC<{ onClose: () => void; onDone: (message: string) => void }> = ({ onClose, onDone }) => {
  const { session, getToken } = useAuth();
  const { t } = useLanguage();
  const { processes, parts, units, master, saveBatch } = useMasterData();
  const defaultDept = session?.user.department_name;
  const [name, setName] = useState(defaultDept && defaultDept !== 'Simulated Department' ? defaultDept : '');
  const [code, setCode] = useState('');
  const [rows, setRows] = useState<DepartmentRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const partByCode = useMemo(() => new Map(parts.map((p) => [p.code, p])), [parts]);
  const unitByCode = useMemo(() => new Map(units.map((u) => [u.code, u])), [units]);
  /** A team by its code, id or EMS department code. */
  const teamByCode = useMemo(() => {
    const m = new Map<string, TeamConfig>();
    for (const tm of master.teams) {
      for (const k of [tm.departmentCode, tm.code, tm.id]) if (k) m.set(k.toUpperCase(), tm);
    }
    return m;
  }, [master.teams]);

  const fail = (err: unknown) => setError(err instanceof ApiError ? `${err.detail} (${err.code})` : String(err));
  const describe = (errs: MasterError[]) => errs.slice(0, 4).map((e) => (e.key ? `${e.key}: ${e.message}` : e.message)).join(' · ');

  const applyDepartments = (departments: EmsDepartment[]) => {
    const found = classifyDepartments(departments, processes.map((p) => p.code));
    const onlyTeam = master.teams.length === 1 ? master.teams[0] : undefined;
    for (const d of found) {
      // A team's processes come from its parts, a part's from its units; a part with no unit keeps its own.
      if (d.level === 'team') {
        d.processes = [];
      } else if (d.level === 'part') {
        const part = partByCode.get(d.code);
        d.processes = part && !units.some((u) => u.part === part.code) ? part.processes : [];
        const team = part?.team ? master.teams.find((x) => x.id === part.team) : undefined;
        const fallback = team ?? (d.parent ? undefined : onlyTeam);
        if (fallback) d.parent = fallback.departmentCode || fallback.code || fallback.id;
      } else {
        const unit = unitByCode.get(d.code);
        Object.assign(d, { parent: unit?.part || d.parent, processes: unit?.processes ?? [] });
      }
    }
    setRows(found);
  };

  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = getToken();
    if (!token) {
      setError('Not signed in to EMS/API.');
      return;
    }
    if (text(name).replace(/%/g, '').length < 3 && text(code).replace(/%/g, '').length < 3) {
      setError(t('settings.emsCriteria', 'Give 3+ characters of the department code or name.'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await departmentsApi.search(token, { department: text(name), departmentCode: text(code) });
      applyDepartments(res.departments);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  // Teams, then each part followed by its units; the rest at the end.
  const ordered = useMemo(() => {
    if (!rows) return [];
    const out: DepartmentRow[] = [...rows.filter((d) => d.level === 'team')];
    for (const p of rows.filter((d) => d.level === 'part')) {
      out.push(p, ...rows.filter((d) => d.level === 'unit' && d.parent === p.code));
    }
    return [...out, ...rows.filter((d) => !out.includes(d))];
  }, [rows]);
  const rowByCode = useMemo(() => new Map((rows ?? []).map((r) => [r.code, r])), [rows]);

  const columns = useMemo<GridColumn<DepartmentRow>[]>(
    () => [
      { key: 'selected', title: 'Load', type: 'checkbox', width: 55, get: (d) => d.selected },
      {
        key: 'level',
        title: 'Level',
        type: 'select',
        width: 80,
        required: true,
        options: LEVELS.map((l) => ({ value: l, label: l })),
        get: (d) => d.level.toUpperCase(),
      },
      { key: 'code', title: 'Department Code', type: 'text', width: 115, required: true, upper: true, get: (d) => d.code },
      { key: 'department', title: 'Department Name - EMS', type: 'text', width: 260, readOnly: true, get: (d) => d.department },
      {
        key: 'parent',
        title: 'Parent Code',
        type: 'text',
        width: 115,
        upper: true,
        get: (d) => d.parent,
        validate: (v, d) => {
          if (d.selected !== true) return null;
          if (d.level === 'UNIT' && !text(v)) return 'Give the code of its part.';
          if (d.level === 'TEAM' && text(v)) return 'A team has no parent.';
          return null;
        },
      },
      {
        key: 'processes',
        title: 'Process',
        type: 'multiselect',
        width: 165,
        options: processes.map((p) => ({ value: p.code, label: p.name })),
        get: (d) => d.processes,
        // The server makes a team's processes from its parts', and a part's from its units' when it has some.
        validate: (v, d) => (d.level === 'TEAM' && list(v).length ? 'Set processes on its parts or units: a team takes theirs.' : null),
      },
      {
        key: 'status',
        title: 'Status',
        type: 'text',
        width: 150,
        readOnly: true,
        get: (d) => {
          const inList = d.level === 'team' ? teamByCode.has(d.code) : d.level === 'part' ? partByCode.has(d.code) : unitByCode.has(d.code);
          return [inList ? 'In list' : '', d.remark ?? ''].filter(Boolean).join(' · ');
        },
      },
    ],
    [processes, teamByCode, partByCode, unitByCode],
  );

  const onImportSave = useCallback(
    async ({ upserts }: GridChanges): Promise<GridSaveError[]> => {
      setError(null);
      const picked = upserts.map((u) => u.draft).filter((d) => d.selected === true);
      if (!picked.length) {
        setError('Check at least one row in the Load column.');
        return [{ key: '', field: null, message: 'No rows selected to load.' }];
      }
      const pickedTeams = picked.filter((d) => d.level === 'TEAM');
      const pickedParts = picked.filter((d) => d.level === 'PART');
      const pickedUnits = picked.filter((d) => d.level === 'UNIT');
      const emsName = (d: Record<string, unknown>) => rowByCode.get(upper(d.code))?.department || text(d.department) || undefined;
      // The name shown everywhere is the EMS name; the code stands in when EMS gives none.
      const nameOf = (d: Record<string, unknown>) => emsName(d) ?? upper(d.code);

      // Teams: an existing team (same EMS code, code or id) is updated, otherwise added.
      const teamIdOf = new Map<string, string>();
      for (const [k, tm] of teamByCode) teamIdOf.set(k, tm.id);
      const teamRows = pickedTeams.map((d) => {
        const code = upper(d.code);
        const old = teamByCode.get(code);
        const id = old?.id ?? teamIdFromCode(code);
        teamIdOf.set(code, id);
        teamIdOf.set(id.toUpperCase(), id);
        return teamToApi({
          id,
          code: old?.code ?? id,
          name: nameOf(d),
          leadName: old?.leadName ?? '',
          leadEmployeeId: old?.leadEmployeeId ?? '',
          assignedProcesses: list(d.processes) as TeamConfig['assignedProcesses'],
          assignedLines: old?.assignedLines ?? [],
          location: old?.location ?? '',
          active: old?.active ?? true,
          department: emsName(d),
          departmentCode: code,
        });
      });

      const partCodes = new Set([...parts.map((p) => p.code.toUpperCase()), ...pickedParts.map((d) => upper(d.code))]);
      const errors: GridSaveError[] = [];
      for (const d of pickedParts) {
        // A part may be loaded without its team (Parent Code empty) and linked later.
        if (upper(d.parent) && !teamIdOf.has(upper(d.parent))) {
          errors.push({ key: upper(d.code), field: 'parent', message: `Team "${upper(d.parent) || '(empty)'}" is not in the list or selected.` });
        }
      }
      for (const d of pickedUnits) {
        if (!partCodes.has(upper(d.parent))) {
          errors.push({ key: upper(d.code), field: 'parent', message: `Part "${upper(d.parent) || '(empty)'}" is not in the list or selected.` });
        }
      }
      if (errors.length) return errors;

      const partRows = pickedParts.map((d) => {
        const code = upper(d.code);
        return partToApi({
          ...(partByCode.get(code) ?? { active: true }),
          code,
          name: nameOf(d),
          department: emsName(d),
          departmentId: rowByCode.get(code)?.departmentId,
          team: upper(d.parent) ? teamIdOf.get(upper(d.parent)) : undefined,
          processes: list(d.processes),
        });
      });
      const unitRows = pickedUnits.map((d) => {
        const code = upper(d.code);
        return unitToApi({
          ...(unitByCode.get(code) ?? { active: true }),
          code,
          name: nameOf(d),
          part: upper(d.parent),
          processes: list(d.processes),
          department: emsName(d),
          departmentId: rowByCode.get(code)?.departmentId,
        });
      });

      for (const [kind, batch] of [['teams', teamRows], ['parts', partRows], ['units', unitRows]] as const) {
        if (!batch.length) continue;
        const errs = await saveBatch(kind, batch, []);
        if (errs.length) {
          setError(describe(errs));
          return errs;
        }
      }
      onDone(`EMS: ${teamRows.length} team(s), ${partRows.length} part(s) and ${unitRows.length} unit(s) loaded.`);
      onClose();
      return [];
    },
    [teamByCode, parts, partByCode, unitByCode, rowByCode, saveBatch, onDone, onClose],
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fadeIn">
      <div
        role="dialog"
        aria-label="Load departments from EMS"
        className="bg-surface dark:bg-slate-900 rounded-2xl max-w-6xl w-full max-h-[92vh] flex flex-col border border-slate-200 dark:border-slate-800 shadow-2xl text-xs"
      >
        <div className="flex items-center justify-between p-5 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h3 className="font-bold text-slate-900 dark:text-slate-100 text-base flex items-center gap-2">
              <CloudDownload className="w-5 h-5 text-blue-600" /> {t('settings.emsModalTitle', 'Load departments from EMS')}
            </h3>
            <p className="text-slate-500 dark:text-slate-400 mt-0.5">
              {t(
                'settings.emsModalDesc',
                'Search by department code or name (3+ characters). The parent part (budget department) of each unit is loaded too. Review or edit the cells, then click Load to system.',
              )}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="text-slate-500 hover:text-slate-600 p-1 rounded-lg dark:text-slate-400">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={search} className="p-5 pb-3 flex gap-2 items-end">
          <div className="w-40">
            <label className={label} htmlFor="dept-code">
              {t('settings.emsCodeLabel', 'Department Code')}
            </label>
            <input id="dept-code" className={`${input} font-mono`} value={code} onChange={(e) => setCode(e.target.value)} placeholder="62729" />
          </div>
          <div className="flex-1">
            <label className={label} htmlFor="dept-q">
              {t('settings.emsNameLabel', 'Department Name')}
            </label>
            <input
              id="dept-q"
              className={input}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('settings.emsNamePlaceholder', 'Name of the team, part or unit, or part of it')}
            />
          </div>
          <button
            type="submit"
            disabled={busy || !getToken()}
            title={!getToken() ? 'Sign in to search live EMS' : undefined}
            className="flex items-center gap-1.5 px-3 py-1.5 font-bold rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />} {t('common.searchEms')}
          </button>
        </form>

        {error && (
          <div role="alert" className="mx-5 mb-2 px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900">
            {error}
          </div>
        )}

        <div className="flex-1 overflow-auto px-5 pb-5">
          {rows === null ? (
            <p className="py-10 text-center text-slate-500 dark:text-slate-400">{t('settings.emsEmptyPrompt', 'Enter a department code or name, then click Search EMS.')}</p>
          ) : rows.length === 0 ? (
            <p className="py-10 text-center text-slate-500 dark:text-slate-400">{t('settings.emsNoResult', 'EMS found no department.')}</p>
          ) : (
            <DataGrid
              label="ems-departments"
              columns={columns}
              rows={ordered}
              rowKey={(d) => d.code}
              keyColumn="code"
              canEdit
              allNew
              saveLabel={t('settings.loadToSystem', 'Load to system')}
              height={400}
              onSave={onImportSave}
              hint="Pick the processes of each unit, or of a part that has no unit. Parent Code: the team of a part (optional), the part of a unit. Uncheck Load or delete rows you do not want, then click Load to system."
            />
          )}
        </div>
      </div>
    </div>
  );
};
