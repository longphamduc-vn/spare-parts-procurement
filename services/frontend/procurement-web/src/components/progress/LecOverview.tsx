import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { usePermissions } from '../../hooks/usePermissions';
import { useNavigate } from 'react-router-dom';
import { useProcurement } from '../../context/ProcurementContext';
import { useLanguage } from '../../context/LanguageContext';
import { usePersistentState } from '../../hooks/usePersistentState';
import { useSgStore } from '../../hooks/useSgStore';
import { setupPath } from '../../routes/config';
import { processKey, sgOverview } from '../../utils/sgTarget';
import { NO_GROUP } from '../../utils/reasonGroups';
import type { RequisitionItem } from '../../types/requisition';
import { groupName, processLabel, totalOf, usd } from './ReasonMatrix';
import { SgOverviewCard, type OverviewGroupStat } from './SgOverviewCard';

const DETAILS_OPEN_KEY = 'ops_procurement_prep_details_open';

interface Props {
  /** Open requisitions of the LEC workbench (before the process / reason filters). */
  queue: RequisitionItem[];
  process: string;
  onProcess: (p: string) => void;
  reason: string;
  onReason: (r: string) => void;
  /** Opens a requisition (from the over purchase detail). */
  onOpen?: (r: RequisitionItem) => void;
  /** Optional Spreadsheet / List toggle shown at the right side of the KPI bar. */
  viewToggle?: React.ReactNode;
}

/** One-line SG state of the month for a folded block. */
export function SgSummary({ target, projected, over }: { target: number | null; projected: number; over: number | null }) {
  const { t } = useLanguage();
  if (target === null) return <>{t('lecOverview.noTargetSet')}</>;
  return (
    <span className={over !== null && over > 0 ? 'text-rose-600 font-semibold' : ''}>
      {usd(projected)} / {usd(target)}
      {over !== null && over > 0 && ` · ${t('lecOverview.overCount', { n: usd(over) })}`}
    </span>
  );
}

/**
 * Compact KPI strip + expandable Split Executive SG Overview Card for Prep meeting.
 */
export const LecOverview: React.FC<Props> = ({ queue, process, onProcess, reason, onReason, viewToggle }) => {
  const { requisitions, currentTeam, teamsList } = useProcurement();
  const canEditTargets = usePermissions().editSg;
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [store] = useSgStore();
  const [team, setTeam] = useState(() => {
    if (queue.some((r) => r.team === currentTeam)) return currentTeam;
    return queue.find((r) => r.team)?.team ?? currentTeam;
  });
  const [detailsOpen, setDetailsOpen] = usePersistentState<boolean>(DETAILS_OPEN_KEY, false);
  const month = new Date().toISOString().slice(0, 7);
  const total = totalOf(queue);
  const sg = sgOverview(
    month,
    team,
    requisitions,
    queue,
    {},
    store[month]?.[team],
    teamsList.find((x) => x.id === team)?.assignedProcesses ?? [],
  );
  const teams = [...new Set([team, ...teamsList.map((x) => x.id)])].map((id) => ({
    id,
    name: teamsList.find((x) => x.id === id)?.name ?? (id || '—'),
  }));
  const teamName = teams.find((x) => x.id === team)?.name ?? (team || '—');
  const sgTotal = sg.total;
  const sgPct = sgTotal.target && sgTotal.target > 0 ? Math.round((sgTotal.projected / sgTotal.target) * 100) : null;
  const sgOver = sgTotal.over !== null && sgTotal.over > 0;
  const hasFilter = process !== 'ALL' || reason !== 'ALL';
  const filterLabel = [process !== 'ALL' && processLabel(process), reason !== 'ALL' && groupName(reason, t)]
    .filter(Boolean)
    .join(' / ');

  const { groupsByProc, countByProc } = useMemo(() => {
    const procMap = new Map<string, Map<string, OverviewGroupStat>>();
    const counts = new Map<string, number>();

    for (const r of queue) {
      if (r.team !== team) continue;
      const p = processKey(r);
      const g = r.reasonGroup || NO_GROUP;
      const amt = (r.approvedQuantity ?? r.quantity) * (r.estimatedPrice || 0);
      const ov = r.overPurchase ? 1 : 0;

      counts.set(p, (counts.get(p) ?? 0) + 1);
      let gm = procMap.get(p);
      if (!gm) {
        gm = new Map();
        procMap.set(p, gm);
      }
      const prev = gm.get(g) ?? { group: g, amount: 0, count: 0, over: 0 };
      gm.set(g, { group: g, amount: prev.amount + amt, count: prev.count + 1, over: prev.over + ov });
    }

    const byProc = new Map<string, OverviewGroupStat[]>();
    for (const [p, gm] of procMap.entries()) {
      byProc.set(
        p,
        [...gm.values()].sort((a, b) => Number(a.group === NO_GROUP) - Number(b.group === NO_GROUP) || b.amount - a.amount),
      );
    }
    return { groupsByProc: byProc, countByProc: counts };
  }, [queue, team]);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3.5 py-2 text-xs">
        <div className="flex items-center gap-2 whitespace-nowrap">
          <span className="font-bold text-slate-900 dark:text-slate-100">
            {total.count} {t('lecOverview.reqShort')}
          </span>
          <span className="text-slate-300 dark:text-slate-700">·</span>
          <span className="font-mono font-bold text-slate-900 dark:text-slate-100">{usd(total.amount)}</span>
          {total.over > 0 && (
            <span className="rounded-full bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 px-2 py-0.5 text-[11px] font-semibold text-rose-600 dark:text-rose-300">
              {t('lecOverview.overCount', { n: total.over })}
            </span>
          )}
          {hasFilter && (
            <button
              type="button"
              onClick={() => {
                onProcess('ALL');
                onReason('ALL');
              }}
              className="inline-flex items-center gap-1 rounded-full bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 px-2 py-0.5 text-[11px] font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50"
              title={t('lecOverview.clearFilter')}
            >
              <span>
                {t('lecOverview.filter')}: {filterLabel}
              </span>
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        <span className="hidden sm:block h-4 w-px bg-slate-200 dark:bg-slate-700" aria-hidden />

        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">SG {month}</span>
          <select
            aria-label="SG team"
            value={team}
            onChange={(e) => setTeam(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-1.5 py-0.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 max-w-[14rem] truncate"
          >
            {teams.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
          {sgTotal.target !== null ? (
            <div className="flex items-center gap-2 whitespace-nowrap">
              <div className="w-20 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden" aria-hidden>
                <div
                  className={`h-full rounded-full ${sgOver ? 'bg-rose-500' : 'bg-indigo-500'}`}
                  style={{ width: `${Math.min(100, sgPct ?? 0)}%` }}
                />
              </div>
              <span className={`font-mono ${sgOver ? 'text-rose-600 font-bold' : 'text-slate-600 dark:text-slate-300'}`}>
                {usd(sgTotal.projected)} / {usd(sgTotal.target)}
                {sgPct !== null && ` (${sgPct}%)`}
              </span>
            </div>
          ) : (
            <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap">{t('lecOverview.noTargetSet')}</span>
          )}
        </div>

        <div className="ml-auto flex items-center gap-2 shrink-0">
          {viewToggle}
          <button
            type="button"
            aria-expanded={detailsOpen}
            onClick={() => setDetailsOpen(!detailsOpen)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            {detailsOpen ? t('lecOverview.hideDetails') : t('lecOverview.details')}
            {detailsOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {detailsOpen && (
        <SgOverviewCard
          ariaLabel="Prep meeting overview"
          teamName={teamName}
          sg={sg}
          groupsByProc={groupsByProc}
          countByProc={countByProc}
          activeProcess={process}
          activeReason={reason}
          onPick={(p, r) => {
            onProcess(p);
            onReason(r);
          }}
          onOpenTargets={() => navigate(setupPath('sg-targets'))}
          canEditTargets={canEditTargets}
        />
      )}
    </div>
  );
};
