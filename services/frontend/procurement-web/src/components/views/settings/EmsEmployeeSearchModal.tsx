import React, { useCallback, useMemo, useState } from 'react';
import { CloudDownload, Loader2, Search, X } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useLanguage } from '../../../context/LanguageContext';
import { ApiError, EmsEmployee, EmsEmployeeSearch, personnelApi } from '../../../services/procurementApi';
import type { PersonnelRole, ProcessType, TeamConfig } from '../../../types';
import { useMasterData } from '../../../context/MasterDataContext';
import { departmentTeamIndex, teamOfDepartment } from '../../../utils/orgMap';
import { PERSONNEL_ROLE_ORDER, personnelRoleLabel } from '../../../utils/permissions';
import { personnelErrorText } from '../../../utils/personnelImport';
import { DataGrid } from '../../grid/DataGrid';
import type { GridChanges, GridColumn, GridSaveError } from '../../grid/types';

interface Props {
  open: boolean;
  teamsList: TeamConfig[];
  allProcesses: ProcessType[];
  onClose: () => void;
  /** After people were added or refreshed: counts for the notice. */
  onImported: (created: number, updated: number) => void | Promise<void>;
}

interface EmsEmployeeRow {
  selected: boolean;
  employee_no: string;
  name: string;
  sso_id: string;
  role: PersonnelRole;
  process: string;
  team: string;
  title: string;
  department: string;
  in_list: boolean;
}

const text = (v: unknown) => String(v ?? '').trim();

const input =
  'w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200 outline-none';
const label = 'text-[10px] font-bold uppercase text-slate-500 block mb-1 dark:text-slate-400';

/**
 * Load people from the EMS employee directory (the EMS employee popup) into Settings > People.
 * Search runs ops-workflow's employee-directory-search workflow; results are reviewed and edited
 * in the DataGrid (role, process, team per person) before loading into the system.
 */
export const EmsEmployeeSearchModal: React.FC<Props> = ({ open, teamsList, allProcesses, onClose, onImported }) => {
  const { session, getToken } = useAuth();
  const { t } = useLanguage();
  const defaultDept = session?.user.department_name;
  const [search, setSearch] = useState<EmsEmployeeSearch>({
    department: defaultDept && defaultDept !== 'Simulated Department' ? defaultDept : '',
  });
  const [results, setResults] = useState<EmsEmployee[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The team comes from the EMS department (Settings tree Team > Part > Unit), never a guess;
  // the process defaults to the team's first one. The role is picked by people (EMS has none).
  const { parts, units } = useMasterData();
  const deptIndex = useMemo(() => departmentTeamIndex({ teams: teamsList, parts, units }), [teamsList, parts, units]);
  const teamByName = useMemo(() => new Map(teamsList.map((tm) => [tm.name, tm])), [teamsList]);
  const defaultProcess = '';
  const defaultTeam = '';

  const rows = useMemo<EmsEmployeeRow[]>(() => {
    if (!results) return [];
    return results.map((e) => {
      const team = teamOfDepartment(e.department, deptIndex);
      return {
        selected: !e.in_list,
        employee_no: e.employee_no,
        name: e.name,
        sso_id: e.sso_id ?? '',
        role: 'ENGINEER',
        process: team?.assignedProcesses[0] ?? '',
        team: team?.name ?? '',
        title: e.title ?? '',
        department: e.department ?? '',
        in_list: e.in_list,
      };
    });
  }, [results, deptIndex]);

  const rawByNo = useMemo(() => {
    const m = new Map<string, Omit<EmsEmployee, 'in_list'>>();
    for (const e of results ?? []) {
      const { in_list: _inList, ...rest } = e;
      m.set(e.employee_no, rest);
    }
    return m;
  }, [results]);

  const columns = useMemo<GridColumn<EmsEmployeeRow>[]>(
    () => [
      { key: 'selected', title: 'Load', type: 'checkbox', width: 55, get: (r) => r.selected },
      { key: 'employee_no', title: t('people.employeeNo', 'Employee no.'), type: 'text', width: 105, readOnly: true, get: (r) => r.employee_no },
      { key: 'name', title: t('people.name', 'Name'), type: 'text', width: 165, readOnly: true, get: (r) => r.name },
      { key: 'sso_id', title: t('people.loginName', 'Login name'), type: 'text', width: 120, readOnly: true, get: (r) => r.sso_id },
      {
        key: 'role',
        title: t('people.role', 'Workflow role'),
        type: 'select',
        width: 110,
        required: true,
        options: PERSONNEL_ROLE_ORDER.map((r) => ({ value: r, label: t(`personnel.role.${r}`, personnelRoleLabel(r)) })),
        get: (r) => r.role,
      },
      {
        key: 'process',
        title: t('people.process', 'Process'),
        type: 'select',
        width: 95,
        options: allProcesses.map((p) => ({ value: p, label: p })),
        get: (r) => r.process,
      },
      {
        key: 'team',
        title: t('people.team', 'Team'),
        type: 'select',
        width: 195,
        options: teamsList.map((tm) => ({ value: tm.name, label: tm.name })),
        get: (r) => r.team,
      },
      { key: 'title', title: t('people.title', 'Title'), type: 'text', width: 120, readOnly: true, get: (r) => r.title },
      { key: 'department', title: t('people.department', 'Department'), type: 'text', width: 220, readOnly: true, get: (r) => r.department },
      {
        key: 'status',
        title: 'Status',
        type: 'text',
        width: 90,
        readOnly: true,
        get: (r) => (r.in_list ? t('people.inList', 'In list') : 'New'),
      },
    ],
    [allProcesses, teamsList, t],
  );

  const onImportSave = useCallback(
    async ({ upserts }: GridChanges): Promise<GridSaveError[]> => {
      const token = getToken();
      if (!token) {
        setError('Not signed in to EMS/API.');
        return [{ key: '', field: null, message: 'Not signed in to EMS/API.' }];
      }
      setError(null);
      const picked = upserts.map((u) => u.draft).filter((d) => d.selected === true);
      if (!picked.length) {
        setError('Check at least one row in the Load column.');
        return [{ key: '', field: null, message: 'No rows selected to load.' }];
      }

      // Every person needs a team (from their department) and a process of that team.
      const problems: GridSaveError[] = [];
      for (const d of picked) {
        const no = text(d.employee_no);
        const tm = teamByName.get(text(d.team));
        if (!tm) {
          problems.push({ key: no, field: 'team', message: t('people.needTeam', 'No team: link the EMS department to a team first (Settings > Organisation).') });
          continue;
        }
        const proc = text(d.process);
        if (!proc) problems.push({ key: no, field: 'process', message: t('people.needProcess', 'Pick a process.') });
        else if (tm.assignedProcesses.length && !tm.assignedProcesses.includes(proc as ProcessType))
          problems.push({ key: no, field: 'process', message: `${t('people.processNotInTeam', 'Not a process of the team')}: ${tm.assignedProcesses.join(', ')}` });
      }
      if (problems.length) {
        setError(t('people.fixRows', 'Fix the marked rows, then load again.'));
        return problems;
      }

      const groups = new Map<string, { role: string; process: string; team: string; items: Omit<EmsEmployee, 'in_list'>[] }>();
      for (const d of picked) {
        const no = text(d.employee_no);
        const raw = rawByNo.get(no);
        if (!raw) continue;
        const role = text(d.role) || 'ENGINEER';
        const proc = text(d.process) || defaultProcess;
        const tm = text(d.team) || defaultTeam;
        const key = `${role}\0${proc}\0${tm}`;
        let grp = groups.get(key);
        if (!grp) {
          grp = { role, process: proc, team: tm, items: [] };
          groups.set(key, grp);
        }
        grp.items.push(raw);
      }

      try {
        let created = 0;
        let updated = 0;
        for (const grp of groups.values()) {
          const res = await personnelApi.emsImport(token, grp.items, {
            role: grp.role,
            process: grp.process,
            team: grp.team,
          });
          created += res.created.length;
          updated += res.updated.length;
        }
        await onImported(created, updated);
        onClose();
        return [];
      } catch (err) {
        const msg = personnelErrorText(err, t);
        setError(msg);
        return [{ key: '', field: null, message: msg }];
      }
    },
    [getToken, rawByNo, defaultProcess, defaultTeam, onImported, onClose, teamByName, t],
  );

  if (!open) return null;

  const fail = (err: unknown) => setError(err instanceof ApiError ? `${err.detail} (${err.code})` : String(err));

  const runSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = getToken();
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      const res = await personnelApi.emsSearch(token, search);
      setResults(res.employees);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const field = (key: keyof EmsEmployeeSearch) => ({
    value: search[key] ?? '',
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setSearch({ ...search, [key]: e.target.value }),
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fadeIn">
      <div
        role="dialog"
        aria-label={t('people.emsTitle', 'Load people from EMS')}
        className="bg-surface dark:bg-slate-900 rounded-2xl max-w-6xl w-full max-h-[92vh] flex flex-col border border-slate-200 dark:border-slate-800 shadow-2xl text-xs"
      >
        <div className="flex items-center justify-between p-5 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h3 className="font-bold text-slate-900 dark:text-slate-100 text-base flex items-center gap-2">
              <CloudDownload className="w-5 h-5 text-blue-600" />
              {t('people.emsTitle', 'Load people from EMS')}
            </h3>
            <p className="text-slate-500 dark:text-slate-400 mt-0.5">
              {t('people.emsIntro', 'Search the EMS employee directory (through ops-workflow; give at least 3 characters), pick people and add them. People already in the list only get their EMS data refreshed. A search can take up to a minute.')}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label={t('common.close', 'Close')} className="text-slate-500 hover:text-slate-600 p-1 rounded-lg dark:text-slate-400">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={runSearch} className="p-5 pb-3 grid grid-cols-2 sm:grid-cols-5 gap-2.5 items-end">
          <div className="sm:col-span-2">
            <label className={label} htmlFor="ems-dept">{t('people.department', 'Department')}</label>
            <input id="ems-dept" className={input} {...field('department')} placeholder="SITE-A Assy Technology" />
          </div>
          <div>
            <label className={label} htmlFor="ems-name">{t('people.name', 'Name')}</label>
            <input id="ems-name" className={input} {...field('employee_name')} />
          </div>
          <div>
            <label className={label} htmlFor="ems-no">{t('people.employeeNo', 'Employee no.')}</label>
            <input id="ems-no" className={`${input} font-mono`} {...field('employee_no')} />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="flex items-center justify-center gap-1.5 px-3 py-1.5 font-bold rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
            {t('people.search', 'Search EMS')}
          </button>
        </form>

        {error && (
          <div role="alert" className="mx-5 mb-2 px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900">
            {error}
          </div>
        )}

        <div className="flex-1 overflow-auto px-5 pb-5">
          {results === null ? (
            <p className="py-10 text-center text-slate-500 dark:text-slate-400">{t('people.emsHint', 'Enter a department, a name or an employee number, then search.')}</p>
          ) : results.length === 0 ? (
            <p className="py-10 text-center text-slate-500 dark:text-slate-400">{t('people.emsNone', 'EMS found nobody.')}</p>
          ) : (
            <DataGrid
              label="ems-employees"
              columns={columns}
              rows={rows}
              rowKey={(r) => r.employee_no}
              keyColumn="employee_no"
              canEdit
              allNew
              saveLabel={t('settings.loadToSystem', 'Load to system')}
              height={400}
              onSave={onImportSave}
              hint="Choose Workflow role, Process and Team for new people, uncheck Load for rows you do not want, then click Load to system."
            />
          )}
        </div>
      </div>
    </div>
  );
};
