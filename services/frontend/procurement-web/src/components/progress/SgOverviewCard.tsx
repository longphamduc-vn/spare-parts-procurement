import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { TEAM_KEY, type SgOverview, type SgRow } from '../../utils/sgTarget';
import { NO_GROUP } from '../../utils/reasonGroups';
import { inputClass } from '../common/Drawer';
import { groupName, usd } from './ReasonMatrix';
import { processLabel } from './leaderSessionFormat';

export interface OverviewGroupStat {
  group: string;
  amount: number;
  count: number;
  over: number;
}

interface SgOverviewCardProps {
  /** Accessible name for the process breakdown area. */
  ariaLabel: string;
  teamName: string;
  sg: SgOverview;
  /** Group stats per process key (for the selected team). */
  groupsByProc: Map<string, OverviewGroupStat[]>;
  /** Open requisition count per process key (for the selected team). */
  countByProc: Map<string, number>;
  /** Currently selected process filter ('ALL' when none). */
  activeProcess: string;
  /** Currently selected reason group filter ('ALL' when none). */
  activeReason: string;
  onPick: (process: string, reason: string) => void;
  /** Link to Settings > SG targets. */
  onOpenTargets: () => void;
  canEditTargets: boolean;
  /** Optional team selector rendered inside the left summary header. */
  teamSelector?: React.ReactNode;
  /** Render flat without outer rounded border (when nested inside a parent card). */
  bare?: boolean;
  /** Optional open/session spend BEFORE leader decisions, to show a live before -> after delta. */
  baselineSession?: number;
  /** Optional baseline projected spend per process BEFORE leader decisions (draws ghost marker bars). */
  baselineByProc?: Map<string, number>;
  /** When true (Meeting screen), renders over-reason inputs for any over-target row. */
  editableOverReason?: boolean;
  canEditOverReason?: boolean;
  onOverReason?: (key: string, text: string) => void;
}

/**
 * Split Executive Overview Card:
 *  - Left (~300px): monthly team SG budget summary with big figure, dual-segment bar and sub-stats.
 *  - Right (flex-1): compact process breakdown with horizontal share bars and clickable reason chips.
 * No dead "—" columns; over-reason inputs only appear when a row is actually over target.
 */
export const SgOverviewCard: React.FC<SgOverviewCardProps> = ({
  ariaLabel,
  teamName,
  sg,
  groupsByProc,
  countByProc,
  activeProcess,
  activeReason,
  onPick,
  onOpenTargets,
  canEditTargets,
  teamSelector,
  bare = false,
  baselineSession,
  baselineByProc,
  editableOverReason = false,
  canEditOverReason = false,
  onOverReason,
}) => {
  const { t } = useLanguage();
  const total = sg.total;
  const totalOpenCount = [...countByProc.values()].reduce((s, n) => s + n, 0);
  const teamPct = total.target && total.target > 0 ? Math.round((total.projected / total.target) * 100) : null;
  const teamOver = total.over !== null && total.over > 0;
  const teamMissing = sg.missingReasons.includes(TEAM_KEY);
  const delta = baselineSession !== undefined ? Math.round(total.session - baselineSession) : 0;

  const shownRows = sg.rows
    .filter((r) => r.target !== null || r.approved > 0 || r.session > 0 || (baselineByProc?.get(r.process) ?? 0) > 0)
    .sort((a, b) => Math.max(b.projected, baselineByProc?.get(b.process) ?? 0) - Math.max(a.projected, baselineByProc?.get(a.process) ?? 0));
  const maxProjected = Math.max(
    ...shownRows.map((r) => Math.max(r.projected, baselineByProc?.get(r.process) ?? 0, r.target ?? 0)),
    1,
  );

  const togglePick = (proc: string, group: string) => {
    const same = activeProcess === proc && activeReason === group;
    onPick(same ? 'ALL' : proc, same ? 'ALL' : group);
  };

  const renderDualBar = (row: Pick<SgRow, 'approved' | 'session' | 'target' | 'over'>) => {
    if (row.target === null) return null;
    const baseProj = baselineSession !== undefined ? row.approved + baselineSession : null;
    const max = Math.max(row.target, row.approved + row.session, baseProj ?? 0, 1);
    const w = (v: number) => `${Math.min(100, (v / max) * 100)}%`;
    const over = row.over !== null && row.over > 0;
    return (
      <div className="relative h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-visible" aria-hidden>
        <div className="absolute inset-0 rounded-full overflow-hidden">
          {baseProj !== null && baseProj !== row.approved + row.session && (
            <div className="absolute inset-y-0 left-0 bg-slate-300/60 dark:bg-slate-600/50 rounded-full" style={{ width: w(baseProj) }} />
          )}
          <div className="absolute inset-y-0 left-0 bg-indigo-600" style={{ width: w(row.approved) }} />
          <div
            className={`absolute inset-y-0 ${over ? 'bg-rose-400' : 'bg-indigo-300 dark:bg-indigo-500/70'}`}
            style={{ left: w(row.approved), width: w(row.session) }}
          />
          {baseProj !== null && baseProj !== row.approved + row.session && (
            <div
              className="absolute inset-y-0 w-0.5 bg-slate-600/80 dark:bg-slate-300/80"
              style={{ left: w(baseProj) }}
              title={t('progressDetail.sg.before', { amount: usd(baseProj) })}
            />
          )}
        </div>
        <div
          className="absolute -top-0.5 -bottom-0.5 w-0.5 bg-slate-900 dark:bg-white rounded-full"
          style={{ left: `calc(${w(row.target)} - 1px)` }}
          title={t('progressDetail.sg.target', { amount: usd(row.target) })}
        />
      </div>
    );
  };

  return (
    <div
      className={
        bare
          ? 'flex flex-col lg:flex-row text-xs'
          : 'flex flex-col lg:flex-row rounded-2xl bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden text-xs'
      }
      aria-label={t('progressDetail.sg.title')}
    >
      {/* Left: Team Budget Summary */}
      <div className="lg:w-80 shrink-0 p-4 bg-slate-50/70 dark:bg-slate-800/30 border-b lg:border-b-0 lg:border-r border-slate-100 dark:border-slate-800 space-y-3">
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              SG {sg.month}
            </span>
            <button
              type="button"
              onClick={onOpenTargets}
              className="shrink-0 inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 whitespace-nowrap"
            >
              {canEditTargets ? t('lecOverview.meeting.openTargets') : t('lecOverview.meeting.viewTargets')}
              <ArrowUpRight className="w-3 h-3" />
            </button>
          </div>
          {teamSelector ?? (
            <button
              type="button"
              onClick={() => onPick('ALL', 'ALL')}
              className="text-left text-sm font-bold text-slate-900 dark:text-slate-100 hover:text-blue-600 block w-full"
              title={teamName}
            >
              {teamName}
            </button>
          )}
        </div>

        <div className="space-y-2">
          <div className="flex items-baseline gap-2 flex-wrap">
            <span className="text-2xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-slate-100">
              {usd(total.projected)}
            </span>
            {total.target !== null ? (
              <>
                <span className="text-xs font-mono text-slate-500">/ {usd(total.target)}</span>
                <span
                  className={`ml-auto rounded-full px-2 py-0.5 text-[11px] font-bold font-mono tabular-nums ${
                    teamOver
                      ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                      : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                  }`}
                >
                  {teamPct ?? 0}%
                </span>
              </>
            ) : (
              <span className="text-[11px] text-slate-500">{t('lecOverview.noTargetSet')}</span>
            )}
          </div>
          {renderDualBar(total)}
        </div>

        <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200/70 dark:border-slate-700/60">
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{t('sgMonth.colApproved')}</div>
            <div className="mt-0.5 font-mono font-bold tabular-nums text-slate-700 dark:text-slate-200">{usd(total.approved)}</div>
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{t('sgMonth.colOpen')}</div>
            <div className={`mt-0.5 font-mono font-bold tabular-nums ${teamOver ? 'text-rose-600' : 'text-slate-900 dark:text-slate-100'}`}>
              {usd(total.session)}
              {totalOpenCount > 0 && <span className="ml-1 text-[10px] font-normal text-slate-500">({totalOpenCount})</span>}
            </div>
            {baselineSession !== undefined && (
              <div className={`mt-0.5 flex h-4 items-center gap-1 text-[10px] font-mono tabular-nums whitespace-nowrap ${delta === 0 ? 'invisible' : ''}`} aria-hidden={delta === 0}>
                <span className="text-slate-500 line-through">{usd(baselineSession)}</span>
                <span className={`font-bold ${delta > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                  {delta > 0 ? `+${usd(delta)}` : `-${usd(Math.abs(delta))}`}
                </span>
              </div>
            )}
          </div>
        </div>

        {editableOverReason && (teamOver || total.overReason) && (
          <div className="pt-2 border-t border-slate-200/70 dark:border-slate-700/60 space-y-1">
            <label className="block text-[10px] font-bold uppercase tracking-wide text-rose-600 dark:text-rose-400" htmlFor="sg-over-team">
              {t('lecOverview.meeting.overReasonCol')}
            </label>
            <input
              id="sg-over-team"
              aria-label={t('progressDetail.sg.overReasonTeam')}
              value={total.overReason}
              onChange={(e) => onOverReason?.(TEAM_KEY, e.target.value)}
              placeholder={t('lecOverview.meeting.missingReason')}
              className={`${inputClass} py-1 text-xs ${teamMissing ? 'border-rose-400 bg-rose-50/40 dark:bg-rose-950/20' : ''}`}
              disabled={!canEditOverReason}
            />
          </div>
        )}
      </div>

      {/* Right: Process Breakdown */}
      <div className="flex-1 min-w-0 p-4 space-y-2.5" role="region" aria-label={ariaLabel}>
        <div className="flex items-center justify-between gap-2">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {t('lecOverview.processes')} ({shownRows.length})
          </div>
          {(activeProcess !== 'ALL' || activeReason !== 'ALL') && (
            <button
              type="button"
              onClick={() => onPick('ALL', 'ALL')}
              className="text-[11px] font-semibold text-blue-600 hover:underline"
            >
              {t('lecOverview.clearFilter')}
            </button>
          )}
        </div>

        {shownRows.length === 0 ? (
          <div className="py-4 text-center text-slate-500">—</div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {shownRows.map((r) => {
              const isProcActive = activeProcess === r.process && activeReason === 'ALL';
              const openCount = countByProc.get(r.process) ?? 0;
              const stats = groupsByProc.get(r.process) ?? [];
              const over = r.over !== null && r.over > 0;
              const missing = sg.missingReasons.includes(r.process);
              const sharePct = r.projected > 0 ? Math.max(3, Math.round((r.projected / maxProjected) * 100)) : 0;
              const baseVal = baselineByProc?.get(r.process);
              const basePct = baseVal !== undefined && baseVal > 0 ? Math.max(3, Math.round((baseVal / maxProjected) * 100)) : 0;
              const targetPct = r.target !== null && r.target > 0 ? Math.min(100, Math.round((r.target / maxProjected) * 100)) : null;
              const procDelta = baseVal !== undefined ? Math.round(r.projected - baseVal) : 0;

              return (
                <div key={r.process} data-sg-row={r.process} className="py-2 first:pt-0 last:pb-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    <button
                      type="button"
                      onClick={() => togglePick(r.process, 'ALL')}
                      className={`w-14 shrink-0 text-center rounded-md px-1.5 py-0.5 text-[11px] font-bold border transition-colors ${
                        isProcActive
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-blue-400 hover:text-blue-600'
                      }`}
                    >
                      {processLabel(r.process, t)}
                    </button>

                    <div
                      className="relative w-24 sm:w-32 shrink-0 h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-visible"
                      aria-hidden
                      title={
                        [
                          procDelta !== 0 ? `Before: ${usd(baseVal ?? 0)} → After: ${usd(r.projected)}` : undefined,
                          r.target !== null ? `Target: ${usd(r.target)}` : undefined,
                        ]
                          .filter(Boolean)
                          .join(' · ') || undefined
                      }
                    >
                      <div className="absolute inset-0 rounded-full overflow-hidden">
                        {procDelta < 0 && (
                          <div
                            className="absolute inset-y-0 left-0 rounded-full bg-slate-300/70 dark:bg-slate-600/60"
                            style={{ width: `${basePct}%` }}
                          />
                        )}
                        {sharePct > 0 && (
                          <div
                            className={`absolute inset-y-0 left-0 rounded-full ${over ? 'bg-rose-500' : 'bg-indigo-500/85'}`}
                            style={{ width: `${procDelta > 0 ? basePct : sharePct}%` }}
                          />
                        )}
                        {procDelta > 0 && (
                          <div
                            className="absolute inset-y-0 rounded-r-full bg-amber-400/90"
                            style={{ left: `${basePct}%`, width: `${Math.max(2, sharePct - basePct)}%` }}
                          />
                        )}
                        {procDelta !== 0 && basePct > 0 && (
                          <div
                            className="absolute inset-y-0 w-0.5 bg-slate-600/75 dark:bg-slate-200/75"
                            style={{ left: `${basePct}%` }}
                          />
                        )}
                      </div>
                      {targetPct !== null && (
                        <div
                          className="absolute -top-0.5 -bottom-0.5 w-0.5 bg-slate-900 dark:bg-white rounded-full"
                          style={{ left: `calc(${targetPct}% - 1px)` }}
                        />
                      )}
                    </div>

                    <div className="w-28 shrink-0 text-right font-mono tabular-nums whitespace-nowrap">
                      <span className={`font-bold ${over ? 'text-rose-600' : 'text-slate-900 dark:text-slate-100'}`}>
                        {usd(r.projected)}
                      </span>
                      {procDelta !== 0 && (
                        <span
                          className={`ml-1 text-[10px] font-bold ${
                            procDelta > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {procDelta > 0 ? `+${usd(procDelta)}` : `-${usd(Math.abs(procDelta))}`}
                        </span>
                      )}
                      {openCount > 0 && procDelta === 0 && <span className="ml-1 text-[10px] text-slate-500">·{openCount}</span>}
                    </div>

                    {r.target !== null && (
                      <span className={`text-[10px] font-mono whitespace-nowrap ${over ? 'text-rose-600 font-semibold' : 'text-slate-500'}`}>
                        / {usd(r.target)}
                      </span>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-[10rem]">
                      {stats.map((s) => {
                        const active = activeProcess === r.process && activeReason === s.group;
                        return (
                          <button
                            key={s.group}
                            type="button"
                            onClick={() => togglePick(r.process, s.group)}
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition-colors ${
                              active
                                ? 'bg-blue-600 border-blue-600 text-white'
                                : s.over > 0
                                  ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-100'
                                  : 'bg-white dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-blue-300 hover:text-blue-700'
                            }`}
                          >
                            <span className="font-medium">{s.group === NO_GROUP ? t('lecOverview.notGrouped') : groupName(s.group, t)}</span>
                            <span className={`font-mono tabular-nums ${active ? 'text-blue-100' : 'text-slate-500'}`}>
                              {usd(s.amount)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {editableOverReason && (over || r.overReason) && (
                    <div className="pl-[4.25rem] max-w-md">
                      <input
                        aria-label={t('progressDetail.sg.overReasonProcess', { process: r.process })}
                        value={r.overReason}
                        onChange={(e) => onOverReason?.(r.process, e.target.value)}
                        placeholder={t('lecOverview.meeting.missingReason')}
                        className={`${inputClass} py-1 text-xs ${missing ? 'border-rose-400 bg-rose-50/40 dark:bg-rose-950/20' : ''}`}
                        disabled={!canEditOverReason}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
