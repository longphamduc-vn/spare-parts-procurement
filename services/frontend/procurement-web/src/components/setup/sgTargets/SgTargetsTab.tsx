import React, { useCallback, useMemo, useState } from 'react';
import { Target } from 'lucide-react';
import { useProcurement } from '../../../context/ProcurementContext';
import { useMasterData } from '../../../context/MasterDataContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useToast } from '../../common/Toast';
import { inputClass } from '../../common/Drawer';
import { DataGrid } from '../../grid/DataGrid';
import type { GridChanges, GridColumn, GridSaveError } from '../../grid/types';
import { SG_DEPT_ROW, SG_STORE_KEY, applyBpTargets, applySgGrid, emptySgMonth, fillEmptySgMonths, monthRange, parseBpTable } from '../../../utils/sgTarget';
import { usePermissions } from '../../../hooks/usePermissions';
import { useSgStore } from '../../../hooks/useSgStore';
import { useFollowedState } from '../../../hooks/useFollowedState';
import { isAnyTeam } from '../../../utils/currentScope';
import { SavedBy } from '../SavedBy';

const addMonths = (month: string, n: number) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};
const MAX_MONTHS = 24;
const usd = (n: number) => `$${Math.round(n).toLocaleString()}`;

/** One grid row: the department (DEPT) or a process, with its target per month. */
interface SgGridRow {
  process: string;
  name: string;
  values: Record<string, number | null>;
}

/**
 * SG (monthly cost target) of a team in a spreadsheet, entered by the team LEC: the department
 * total (DEPT) and a row per process, one column per month. Type, or paste a block from Excel,
 * add a row for any process, then save. The leader review compares the spend with it.
 */
export const SgTargetsTab: React.FC = () => {
  const { currentTeam, teamsList } = useProcurement();
  const { processes } = useMasterData();
  const { t } = useLanguage();
  const notify = useToast();
  const [store, setStore] = useSgStore();
  const thisMonth = new Date().toISOString().slice(0, 7);
  const [from, setFrom] = useState(thisMonth);
  const [to, setTo] = useState(addMonths(thisMonth, 5));
  // The header's team leads ("all teams" opens the first one); another may be picked here.
  const [team, setTeam] = useFollowedState((!isAnyTeam(currentTeam) && currentTeam) || teamsList[0]?.id || '');
  const canEdit = usePermissions().editSg;
  const months = useMemo(() => monthRange(from, to, MAX_MONTHS), [from, to]);
  const teamName = teamsList.find((x) => x.id === team)?.name ?? team;

  const rows = useMemo<SgGridRow[]>(() => {
    const monthOf = (mo: string) => store[mo]?.[team] ?? emptySgMonth();
    const teamProcesses = teamsList.find((x) => x.id === team)?.assignedProcesses ?? [];
    const procs = [...new Set([...teamProcesses, ...months.flatMap((mo) => [...(monthOf(mo).processes ?? []), ...Object.keys(monthOf(mo).targets)])])].sort();
    const dept: SgGridRow = { process: SG_DEPT_ROW, name: `${teamName} (${t('sgTargets.department')})`, values: Object.fromEntries(months.map((mo) => [mo, monthOf(mo).teamTarget])) };
    return [
      dept,
      ...procs.map((p) => ({
        process: p,
        name: processes.find((x) => x.code === p)?.name ?? '',
        values: Object.fromEntries(months.map((mo) => [mo, monthOf(mo).targets[p] ?? null])),
      })),
    ];
  }, [store, team, months, teamsList, processes, teamName, t]);

  const columns = useMemo<GridColumn<SgGridRow>[]>(
    () => [
      {
        key: 'process',
        title: t('common.process'),
        type: 'select',
        required: true,
        upper: true,
        width: 110,
        options: [
          { value: SG_DEPT_ROW, label: SG_DEPT_ROW },
          ...processes.filter((p) => p.active).sort((a, b) => a.code.localeCompare(b.code)).map((p) => ({ value: p.code, label: p.code })),
        ],
        get: (r) => r.process,
      },
      { key: 'name', title: t('sgTargets.name'), type: 'text', readOnly: true, width: 200, get: (r) => r.name },
      ...months.map<GridColumn<SgGridRow>>((mo) => ({
        key: mo,
        title: mo,
        type: 'number',
        width: 100,
        get: (r) => r.values[mo] ?? '',
        validate: (v) => (typeof v === 'number' && v < 0 ? t('sgTargets.negative') : null),
      })),
    ],
    [months, processes, t],
  );

  const onSave = useCallback(
    async ({ upserts, deletes }: GridChanges): Promise<GridSaveError[]> => {
      setStore((all) => applySgGrid(all, team, months, upserts, deletes));
      notify(t('sgTargets.saved', { team: teamName, changed: upserts.length, deleted: deletes.length }));
      return [];
    },
    [setStore, team, months, notify, t, teamName],
  );

  // BP table copied from Excel (team name + one column per month): department targets of every team in it.
  const [bpOpen, setBpOpen] = useState(false);
  const [bpText, setBpText] = useState('');
  const bp = useMemo(() => (bpText.trim() ? parseBpTable(bpText, teamsList) : null), [bpText, teamsList]);
  const bpCount = bp ? Object.values(bp.targets).reduce((n, months) => n + Object.keys(months).length, 0) : 0;
  const applyBp = () => {
    if (!bp || !bpCount || bp.errors.length) return;
    setStore((all) => applyBpTargets(all, bp.targets));
    const names = Object.keys(bp.targets).map((id) => teamsList.find((x) => x.id === id)?.name ?? id);
    notify(t('sgTargets.bpImported', { n: bpCount, teams: names.join(', ') }));
    setBpText('');
    setBpOpen(false);
  };

  const overSplit = months.filter((mo) => {
    const m = store[mo]?.[team];
    return m && m.teamTarget !== null && Object.values(m.targets).reduce((n, v) => n + v, 0) > m.teamTarget;
  });

  return (
    <section className="space-y-3" aria-label="SG targets">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Target className="w-4 h-4 text-indigo-600" />
        <span className="text-sm font-bold text-slate-900 dark:text-slate-100">{t('sgTargets.title')}</span>
        <SavedBy storageKey={SG_STORE_KEY} />
        <select aria-label="SG team" value={team} onChange={(e) => setTeam(e.target.value)} className={`${inputClass} w-auto font-semibold`}>
          {teamsList.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
        <span className="text-slate-500 dark:text-slate-400">{t('sgTargets.from')}</span>
        <input type="month" aria-label={t('sgTargets.fromMonth')} value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} className={`${inputClass} w-auto`} />
        <span className="text-slate-500 dark:text-slate-400">{t('sgTargets.to')}</span>
        <input type="month" aria-label={t('sgTargets.toMonth')} value={to} onChange={(e) => e.target.value && setTo(e.target.value)} className={`${inputClass} w-auto`} />
        {canEdit && months.length > 0 && (
          <button
            type="button"
            onClick={() => {
              const res = fillEmptySgMonths(store, team, months);
              if (!res.filled.length) {
                notify(t('sgTargets.nothingToRepeat'), { tone: 'warning' });
                return;
              }
              setStore(res.store);
              notify(t('sgTargets.repeated', { months: res.filled.join(', ') }));
            }}
            className="px-2.5 py-1 rounded-lg border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 font-semibold hover:bg-indigo-50 dark:hover:bg-indigo-950"
          >
            {t('sgTargets.repeat')}
          </button>
        )}
        {canEdit && (
          <button
            type="button"
            aria-expanded={bpOpen}
            onClick={() => setBpOpen((o) => !o)}
            className="px-2.5 py-1 rounded-lg border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 font-semibold hover:bg-indigo-50 dark:hover:bg-indigo-950"
          >
            {t('sgTargets.pasteBp')}
          </button>
        )}
        {!canEdit && <span className="text-slate-500 dark:text-slate-400">{t('sgTargets.onlyLec')}</span>}
      </div>

      {bpOpen && canEdit && (
        <div className="space-y-2 rounded-xl border border-indigo-200 dark:border-indigo-800 p-3">
          <p className="text-xs text-slate-600 dark:text-slate-300">
            {t('sgTargets.bpHelp')}
          </p>
          <textarea
            aria-label="BP table"
            value={bpText}
            onChange={(e) => setBpText(e.target.value)}
            className={`${inputClass} h-24 font-mono text-[11px]`}
          />
          {bp && (
            <div className="text-xs space-y-0.5">
              {bpCount > 0 && (
                <p className="text-emerald-700">
                  {Object.entries(bp.targets)
                    .map(([id, byMonth]) => `${teamsList.find((x) => x.id === id)?.name ?? id}: ${Object.keys(byMonth).length} ${t('sgTargets.months')} (${Object.keys(byMonth).sort()[0]} → ${Object.keys(byMonth).sort().slice(-1)[0]})`)
                    .join(' · ')}
                </p>
              )}
              {bp.unknownTeams.length > 0 && (
                <p className="text-amber-700">{t('sgTargets.unknownTeams', { teams: bp.unknownTeams.join(', ') })}</p>
              )}
              {bp.errors.map((e) => (
                <p key={e} className="text-rose-600">{e}</p>
              ))}
            </div>
          )}
          <button
            type="button"
            disabled={!bpCount || Boolean(bp?.errors.length)}
            onClick={applyBp}
            className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold disabled:opacity-40"
          >
            {t('sgTargets.writeMonths', { n: bpCount })}
          </button>
        </div>
      )}

      {months.length === 0 ? (
        <p className="text-xs text-rose-600">{t('sgTargets.badRange')}</p>
      ) : (
        <DataGrid
          key={`${team}|${months.join(',')}`}
          label={`SG ${teamName}`}
          columns={columns}
          rows={rows}
          rowKey={(r) => r.process}
          keyColumn="process"
          canEdit={canEdit}
          onSave={onSave}
          height={360}
          hint={t('sgTargets.gridHint', { row: SG_DEPT_ROW, max: MAX_MONTHS })}
        />
      )}
      {overSplit.length > 0 && (
        <p className="text-[11px] text-amber-700 dark:text-amber-300">
          {t('sgTargets.overSplitIn')}
          {overSplit
            .map((mo) => {
              const m = store[mo][team];
              return `${mo} (${usd(Object.values(m.targets).reduce((n, v) => n + v, 0))} > ${usd(m.teamTarget ?? 0)})`;
            })
            .join(', ')}
        </p>
      )}
    </section>
  );
};
