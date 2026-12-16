import React from 'react';
import { Target } from 'lucide-react';
import { inputClass } from '../common/Drawer';
import { TEAM_KEY, type GroupSpend, type SgOverview, type SgRow } from '../../utils/sgTarget';
import { useLanguage } from '../../context/LanguageContext';

const usd = (n: number) => `$${Math.round(n).toLocaleString()}`;
const pct = (used: number, target: number | null) => (target && target > 0 ? Math.round((used / target) * 100) : null);

interface Props {
  overview: SgOverview;
  teams: { id: string; name: string }[];
  onTeam: (team: string) => void;
  /** LEC of the team (and admin) enter targets and over reasons. */
  canEdit: boolean;
  processLabel: (p: string) => string;
  /** Opens Settings > SG targets, where the team LEC enters the targets. */
  onOpenTargets: () => void;
  onReason: (key: string, text: string) => void;
  /** Overview only (LEC workbench): reasons are shown, not entered; the session column is the open queue. */
  readOnly?: boolean;
  /** Inside a frame of its own (a folding block): no card border. */
  bare?: boolean;
  /** LEC's reason groups behind the spend, per process and TEAM_KEY: the over reason until one is written. */
  groups?: Record<string, GroupSpend>;
}

const Bar: React.FC<{ row: Pick<SgRow, 'approved' | 'session' | 'target'> }> = ({ row }) => {
  if (row.target === null) return null;
  const max = Math.max(row.target, row.approved + row.session, 1);
  const w = (v: number) => `${Math.min(100, (v / max) * 100)}%`;
  return (
    <div className="relative h-2 w-full rounded bg-slate-100 dark:bg-slate-800 overflow-hidden" aria-hidden>
      <div className="absolute inset-y-0 left-0 bg-indigo-500" style={{ width: w(row.approved) }} />
      <div className="absolute inset-y-0 bg-indigo-300 dark:bg-indigo-700" style={{ left: w(row.approved), width: w(row.session) }} />
      <div className="absolute inset-y-0 w-0.5 bg-slate-900 dark:bg-white" style={{ left: `calc(${w(row.target)} - 1px)` }} />
    </div>
  );
};

/** SG (monthly cost target) of one team for the meeting month: department total and per process, with over reasons. */
export const SgMonthCard: React.FC<Props> = ({ overview, teams, onTeam, canEdit, processLabel, onOpenTargets, onReason, readOnly = false, bare = false, groups = {} }) => {
  const { t } = useLanguage();
  const teamName = teams.find((x) => x.id === overview.team)?.name ?? overview.team ?? '—';
  const total = overview.total;
  const overSplit = total.target !== null && overview.processTargetSum > total.target;
  // In a folding block: processes with no target and nothing spent are left out.
  const shown = bare ? overview.rows.filter((r) => r.target !== null || r.approved > 0 || r.session > 0) : overview.rows;
  const hidden = overview.rows.length - shown.length;

  const line = (r: SgRow, label: string, strong: boolean) => {
    const over = r.over !== null && r.over > 0;
    const missing = overview.missingReasons.includes(r.process);
    const p = pct(r.projected, r.target);
    const name = r.process === TEAM_KEY ? 'team' : r.process;
    // The reason groups LEC set on the requisitions behind the spend (not grouped = "?").
    const spend = groups[r.process] ?? [];
    const groupText = spend.map((g) => `${g.group || t('sgMonth.notGrouped')} ${usd(g.amount)}`).join(' · ');
    const named = spend.filter((g) => g.group).map((g) => g.group);
    return (
      <tr key={r.process} data-sg-row={name} className={strong ? 'bg-indigo-50/60 dark:bg-indigo-950/30' : ''}>
        <td className={`p-1.5 whitespace-nowrap ${strong ? 'font-black' : 'font-bold'}`}>{label}</td>
        <td className="p-1.5 text-right">
<span data-sg-target={name} className="font-mono">{r.target === null ? '—' : usd(r.target)}</span>
        </td>
        <td className="p-1.5 text-right font-mono">{usd(r.approved)}</td>
        <td className="p-1.5 text-right font-mono">{usd(r.session)}</td>
        <td className="p-1.5">
          <Bar row={r} />
          <div className={`mt-0.5 text-[10px] font-mono ${over ? 'text-rose-600 font-bold' : 'text-slate-500'} dark:text-slate-400`}>
            {usd(r.projected)}
            {p !== null && ` · ${p}%`}
            {over && ` · ${t('sgMonth.over')} ${usd(r.over ?? 0)}`}
          </div>
        </td>
        <td className="p-1.5">
          {readOnly ? (
            r.overReason ? (
              <span className="text-slate-600">{r.overReason}</span>
            ) : groupText ? (
              <span className={over ? 'text-rose-700 dark:text-rose-300' : 'text-slate-500 dark:text-slate-400'} title={t('sgMonth.fromReasonGroups')}>
                {groupText}
              </span>
            ) : (
              <span className={missing ? 'text-rose-600 font-semibold' : 'text-slate-600'}>{over ? t('sgMonth.noReasonYet') : '—'}</span>
            )
          ) : over || r.overReason ? (
            <input
              aria-label={`SG over reason ${name}`}
              value={r.overReason}
              onChange={(e) => onReason(r.process, e.target.value)}
              placeholder={t('sgMonth.requiredWhenOver')}
              className={`${inputClass} min-w-[12rem] ${missing ? 'border-rose-400' : ''}`}
              disabled={!canEdit}
            />
          ) : (
            <span className="text-slate-300">—</span>
          )}
          {/* Leader review: fill the over reason from LEC's reason groups in one click. */}
          {!readOnly && over && !r.overReason && named.length > 0 && canEdit && (
            <button type="button" onClick={() => onReason(r.process, named.join(', '))} className="mt-0.5 block text-[10px] font-semibold text-indigo-600 hover:underline text-left" title={groupText}>
              {t('sgMonth.useReasonGroups')}: {named.join(', ')}
            </button>
          )}
        </td>
      </tr>
    );
  };

  return (
    <div className={bare ? 'space-y-3' : 'p-4 rounded-2xl bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3'} aria-label="SG monthly cost target">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
          {!bare && (
            <>
              <Target className="w-4 h-4 text-indigo-600" />
              {t('sgMonth.title', { month: overview.month })}
            </>
          )}
          <select
            aria-label="SG team"
            value={overview.team}
            onChange={(e) => onTeam(e.target.value)}
            className={`${inputClass} w-auto font-semibold`}
          >
            {teams.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </div>
        <button type="button" onClick={onOpenTargets} className="text-[11px] font-semibold text-indigo-600 hover:underline">
          {canEdit ? t('sgMonth.enterTargets') : t('sgMonth.viewTargets')}
        </button>
      </div>
      <table className="w-full text-xs">
        <thead className="text-[10px] uppercase text-slate-500 dark:text-slate-400">
          <tr>
            <th className="p-1.5 text-left">{t('sgMonth.colDeptProcess')}</th>
            <th className="p-1.5 text-right">{t('sgMonth.colTarget')}</th>
            <th className="p-1.5 text-right">{t('sgMonth.colApproved')}</th>
            <th className="p-1.5 text-right">{readOnly ? t('sgMonth.colOpen') : t('sgMonth.colSession')}</th>
            <th className="p-1.5 w-1/4">{t('sgMonth.colProjected')}</th>
            <th className="p-1.5 text-left">{t('sgMonth.colOverReason')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {line(total, teamName, true)}
          {shown.map((r) => line(r, processLabel(r.process), false))}
        </tbody>
      </table>
      {hidden > 0 && (
        <p className="text-[10px] text-slate-500 dark:text-slate-400">
          {t('sgMonth.hiddenProcesses', { n: hidden })}
        </p>
      )}
      {overSplit && (
        <p className="text-[11px] text-amber-700 dark:text-amber-300">
          {t('sgMonth.overSplit', { sum: usd(overview.processTargetSum), target: usd(total.target ?? 0) })}
        </p>
      )}
      <p className="text-[10px] text-slate-500 dark:text-slate-400">
        {readOnly ? t('sgMonth.legendReadOnly') : t('sgMonth.legendSession')}
      </p>
    </div>
  );
};
