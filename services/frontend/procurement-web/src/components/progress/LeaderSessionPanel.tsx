import React, { useMemo, useReducer, useState } from 'react';
import { usePermissions } from '../../hooks/usePermissions';
import { useNavigate } from 'react-router-dom';
import { setupPath } from '../../routes/config';
import { ChevronDown, ChevronUp, ClipboardCopy, Download, Users, X } from 'lucide-react';
import { useProcurement } from '../../context/ProcurementContext';
import { useLanguage } from '../../context/LanguageContext';
import { usePersistentState } from '../../hooks/usePersistentState';
import { SgOverviewCard, type OverviewGroupStat } from './SgOverviewCard';
import { TEAM_KEY, emptySgMonth, processKey, sessionTeams, sgOverview, type SgMonth } from '../../utils/sgTarget';
import { NO_GROUP } from '../../utils/reasonGroups';
import { useSgStore } from '../../hooks/useSgStore';
import { useToast } from '../common/Toast';
import { EmptyState } from '../common/EmptyState';
import { lookupQCode } from '../../data/nexacroItems';
import { useDownloadTable } from '../../hooks/useDownloadTable';
import { stampedFileName } from '../../utils/csv';
import { groupName, totalOf } from './ReasonMatrix';
import {
  agendaRows,
  agendaSections,
  buildAgenda,
  defaultSessionCode,
  groupBriefing,
  leaderQueue,
  stockPicture,
  summarize,
  type AgendaGroup,
  type AgendaGrouping,
  type SessionDecision,
} from '../../utils/leaderReview';
import { LeaderSessionHeader, type Meeting } from './LeaderSessionHeader';
import { LeaderSessionTable, type SessionRows } from './LeaderSessionTable';
import { processLabel, toggled, usd } from './leaderSessionFormat';
import { useAgendaFilters } from './useAgendaFilters';

const meetingReducer = (m: Meeting, patch: Partial<Meeting>): Meeting => ({ ...m, ...patch });
const DETAILS_OPEN_KEY = 'ops_procurement_leader_details_open';

export const LeaderSessionPanel: React.FC = () => {
  const { requisitions, currentTeam, teamsList, demandReasons, recordLeaderSession } = useProcurement();
  const notify = useToast();
  const download = useDownloadTable();
  const navigate = useNavigate();
  const perms = usePermissions();
  const canRecord = perms.recordLeaderStep;
  const { t } = useLanguage();

  const queue = useMemo(() => leaderQueue(requisitions), [requisitions]);
  const [meeting, setMeeting] = useReducer(meetingReducer, undefined, () => ({
    date: new Date().toISOString().slice(0, 10),
    code: '',
    leader: teamsList.find((tm) => tm.id === currentTeam)?.leadName ?? '',
  }));
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [decisions, setDecisions] = useState<Record<string, SessionDecision>>({});
  const [openReqs, setOpenReqs] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<string[]>([]);
  const filters = useAgendaFilters(queue);
  const [detailsOpen, setDetailsOpen] = usePersistentState<boolean>(DETAILS_OPEN_KEY, false);
  const [sgStore, setSgStore] = useSgStore();
  // SG of one team at a time: the LEC's own team first, or first team present in queue.
  const [sgTeam, setSgTeam] = useState<string>(() => {
    if (queue.some((r) => r.team === currentTeam)) return currentTeam;
    return queue.find((r) => r.team)?.team ?? currentTeam;
  });

  const { date, leader } = meeting;
  const sessionCode = meeting.code || defaultSessionCode(date);
  const demandLabel = (c: string) => demandReasons.find((d) => d.code === c)?.label ?? c;
  const groupLabel = (c: string) => groupName(c, t);
  const queueTotal = totalOf(queue);
  const { visibleQueue, grouping, setGrouping } = filters;
  const inSession = visibleQueue.filter((r) => !excluded.has(r.id));
  const agenda = buildAgenda(inSession, undefined, lookupQCode);
  const sections = useMemo(() => agendaSections(visibleQueue, grouping, lookupQCode), [visibleQueue, grouping]);
  const month = date.slice(0, 7);
  const teamName = (id: string) => teamsList.find((tm) => tm.id === id)?.name ?? (id || '—');
  const sgOf = (team: string) =>
    sgOverview(month, team, requisitions, inSession, decisions, sgStore[month]?.[team], teamsList.find((tm) => tm.id === team)?.assignedProcesses ?? []);
  const sg = sgOf(sgTeam);
  const sgTotal = sg.total;
  const sgPct = sgTotal.target && sgTotal.target > 0 ? Math.round((sgTotal.projected / sgTotal.target) * 100) : null;
  const sgOver = sgTotal.over !== null && sgTotal.over > 0;
  const anyMissingSgReason = sessionTeams(inSession).some((tm) => sgOf(tm).missingReasons.length > 0);
  const updateSg = (patch: (m: SgMonth) => void) =>
    setSgStore((all) => {
      const cur = all[month]?.[sgTeam] ?? emptySgMonth();
      const next: SgMonth = { teamTarget: cur.teamTarget, targets: { ...cur.targets }, overReasons: { ...cur.overReasons }, processes: [...(cur.processes ?? [])] };
      patch(next);
      return { ...all, [month]: { ...(all[month] ?? {}), [sgTeam]: next } };
    });
  const stockOf = (g: AgendaGroup) => stockPicture(g, lookupQCode, requisitions);
  const summary = summarize(agenda);
  const coverable = agenda.filter((g) => g.flags.includes('STOCK_COVERS')).length;
  const session = { code: sessionCode, date, leader, decisions };
  const exceptions = inSession.filter((r) => decisions[r.id] && decisions[r.id].outcome !== 'APPROVE').length;

  const activeProcess = filters.processFilter.size === 1 ? [...filters.processFilter][0] : 'ALL';
  const activeReason = filters.reasonFilter.size === 1 ? [...filters.reasonFilter][0] : 'ALL';
  const hasFilter = filters.processFilter.size > 0 || filters.reasonFilter.size > 0;
  const filterLabel = [
    filters.processFilter.size > 0 && [...filters.processFilter].map((p) => processLabel(p, t)).join(', '),
    filters.reasonFilter.size > 0 && [...filters.reasonFilter].map(groupLabel).join(', '),
  ]
    .filter(Boolean)
    .join(' / ');

  const leaderOptions = useMemo(() => {
    const seen = new Set<string>();
    const opts: { value: string; label: string }[] = [];
    for (const tm of teamsList) {
      const name = tm.leadName?.trim();
      if (!name || seen.has(name)) continue;
      seen.add(name);
      opts.push({ value: name, label: `${name} (${tm.name})` });
    }
    return opts;
  }, [teamsList]);

  // Original open spend for the selected SG team before any leader decisions (Reject / Changes / Qty edits).
  const { baselineSgTeamSession, baselineByProc } = useMemo(() => {
    const map = new Map<string, number>();
    let totalBase = 0;
    for (const r of sg.rows) {
      if (r.approved > 0) map.set(r.process, r.approved);
    }
    for (const r of inSession) {
      if ((r.team ?? '') !== sgTeam) continue;
      const amt = (r.approvedQuantity ?? r.quantity) * (r.estimatedPrice || 0);
      totalBase += amt;
      const p = processKey(r);
      map.set(p, (map.get(p) ?? 0) + amt);
    }
    return { baselineSgTeamSession: totalBase, baselineByProc: map };
  }, [inSession, sgTeam, sg.rows]);
  const sgDelta = Math.round(sgTotal.session - baselineSgTeamSession);

  // Group live approved requisitions of the selected SG team by process and reason group.
  const { groupsByProc, countByProc } = useMemo(() => {
    const procMap = new Map<string, Map<string, OverviewGroupStat>>();
    const counts = new Map<string, number>();

    for (const r of inSession) {
      if ((r.team ?? '') !== sgTeam) continue;
      const d = decisions[r.id];
      if (d && d.outcome !== 'APPROVE') continue;
      const p = processKey(r);
      const g = r.reasonGroup || NO_GROUP;
      const qty = d?.approvedQty ?? r.approvedQuantity ?? r.quantity;
      const amt = qty * (r.estimatedPrice || 0);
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
  }, [inSession, sgTeam, decisions]);

  const rows: SessionRows = {
    decisions,
    onDecision: (id, patch) => setDecisions((all) => ({ ...all, [id]: { ...(all[id] ?? { outcome: 'APPROVE' }), ...patch } })),
    excluded,
    onToggleExcluded: (id) => setExcluded((s) => toggled(s, id)),
    openReqs,
    onToggleReq: (id) => setOpenReqs((s) => toggled(s, id)),
    canRecord,
    demandLabel,
    groupLabel,
  };

  const copyBriefing = async () => {
    const text = agenda.map((g) => `[${g.itemCode ?? g.key}] ${g.title}\n${groupBriefing(g, demandLabel, stockOf(g))}`).join('\n\n');
    try {
      await navigator.clipboard.writeText(text);
      notify(t('leaderSession.leader.briefingCopied', { n: agenda.length }));
    } catch {
      notify(t('leaderSession.leader.clipboardBlocked'));
    }
  };

  const record = () => {
    // Every team in the session: over its department or a process target needs the reason first.
    const missing = sessionTeams(inSession).flatMap((team) =>
      sgOf(team).missingReasons.map((k) => {
        const what = k === TEAM_KEY ? teamName(team) : `${teamName(team)} · ${processLabel(k, t)}`;
        return t('lecOverview.overSgTarget', { what, month });
      }),
    );
    if (missing.length) {
      setErrors(missing);
      setDetailsOpen(true);
      return;
    }
    const result = recordLeaderSession(inSession.map((r) => r.id), session);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors([]);
    setDecisions({});
    setExcluded(new Set());
    const { APPROVE, CHANGES, REJECT } = result.counts;
    notify(t('leaderSession.leader.recorded', { code: sessionCode, approved: APPROVE, changes: CHANGES, rejected: REJECT }));
  };

  if (!queue.length) {
    return (
      <div className="rounded-2xl bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <EmptyState icon={Users}>{t('lecOverview.meeting.empty')}</EmptyState>
      </div>
    );
  }

  const handleMeeting = (patch: Partial<Meeting>) => {
    setMeeting(patch);
    if (patch.leader) {
      const matchedTeam = teamsList.find((tm) => tm.leadName?.trim() === patch.leader?.trim());
      if (matchedTeam) setSgTeam(matchedTeam.id);
    }
  };

  return (
    <section className="space-y-3 pb-20" aria-label={t('leaderSession.leader.session')}>
      {/* One single unified card: session header bar + either compact KPI strip or expanded executive overview. */}
      <div className="rounded-2xl bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
        <LeaderSessionHeader
          meeting={meeting}
          sessionCode={sessionCode}
          onMeeting={handleMeeting}
          canRecord={canRecord}
          leaderOptions={leaderOptions}
          right={
            <>
              <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden text-[11px] font-semibold" role="group" aria-label={t('lecOverview.groupBy')}>
                {(
                  [
                    ['PROCESS', t('lecOverview.process')],
                    ['REASON', t('lecOverview.reasonGroup')],
                    ['ITEM', t('lecOverview.item')],
                  ] as const
                ).map(([id, text]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={grouping === id}
                    onClick={() => setGrouping(id as AgendaGrouping)}
                    className={`px-2 py-1 whitespace-nowrap ${
                      grouping === id ? 'bg-blue-600 text-white' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
                    }`}
                  >
                    {text}
                  </button>
                ))}
              </div>
              <button
                type="button"
                aria-expanded={detailsOpen}
                onClick={() => setDetailsOpen(!detailsOpen)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                {detailsOpen ? t('lecOverview.hideDetails') : t('lecOverview.details')}
                {detailsOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            </>
          }
        />

        {detailsOpen ? (
          <SgOverviewCard
            ariaLabel="Meeting overview"
            teamName={teamName(sgTeam)}
            bare
            baselineSession={baselineSgTeamSession}
            baselineByProc={baselineByProc}
            sg={sg}
            groupsByProc={groupsByProc}
            countByProc={countByProc}
            activeProcess={activeProcess}
            activeReason={activeReason}
            onPick={(p, r) => filters.pick(p, r)}
            onOpenTargets={() => navigate(setupPath('sg-targets'))}
            canEditTargets={perms.editSg}
            editableOverReason
            canEditOverReason={perms.editSg}
            onOverReason={(key, text) =>
              updateSg((m) => {
                m.overReasons[key] = text;
              })
            }
          />
        ) : (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2 text-xs bg-slate-50/50 dark:bg-slate-800/20">
            <div className="flex flex-wrap items-center gap-2 whitespace-nowrap">
              <span className="font-bold text-slate-900 dark:text-slate-100">
                {queueTotal.count} {t('lecOverview.reqShort')}
              </span>
              <span className="text-slate-300 dark:text-slate-700">·</span>
              <span className="font-mono font-bold text-slate-900 dark:text-slate-100">{usd(queueTotal.amount)}</span>
              {summary.overPurchase > 0 && (
                <span className="rounded-full bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 px-2 py-0.5 text-[11px] font-semibold text-rose-600 dark:text-rose-300">
                  {t('lecOverview.overCount', { n: summary.overPurchase })}
                </span>
              )}
              {coverable > 0 && (
                <span className="rounded-full bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-900 px-2 py-0.5 text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                  {t('lecOverview.meeting.stockCovers', { n: coverable })}
                </span>
              )}
              {exceptions > 0 && (
                <span className="rounded-full bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                  {t('lecOverview.meeting.exceptions', { n: exceptions })}
                </span>
              )}
              {hasFilter && (
                <button
                  type="button"
                  onClick={() => {
                    filters.setProcessFilter(new Set());
                    filters.setReasonFilter(new Set());
                  }}
                  className="inline-flex items-center gap-1 rounded-full bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 px-2 py-0.5 text-[11px] font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-100"
                  title={t('lecOverview.clearFilter')}
                >
                  <span>
                    {t('lecOverview.filter')}: {filterLabel}
                  </span>
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <span className="hidden lg:block h-4 w-px bg-slate-200 dark:bg-slate-700" aria-hidden />

            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">SG {month}</span>
              <span className="font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">{teamName(sgTeam)}</span>
              {sgTotal.target !== null ? (
                <div className="flex items-center gap-2 whitespace-nowrap">
                  <div className="w-20 h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden" aria-hidden>
                    <div className={`h-full rounded-full ${sgOver ? 'bg-rose-500' : 'bg-indigo-500'}`} style={{ width: `${Math.min(100, sgPct ?? 0)}%` }} />
                  </div>
                  <span className={`font-mono ${sgOver ? 'text-rose-600 font-bold' : 'text-slate-600 dark:text-slate-300'}`}>
                    {usd(sgTotal.projected)} / {usd(sgTotal.target)}
                    {sgPct !== null && ` (${sgPct}%)`}
                  </span>
                  {sgDelta !== 0 && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-mono font-bold ${
                        sgDelta > 0
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                          : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                      }`}
                    >
                      {sgDelta > 0 ? `+${usd(sgDelta)}` : `-${usd(Math.abs(sgDelta))}`}
                    </span>
                  )}
                </div>
              ) : (
                <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap">{t('lecOverview.noTargetSet')}</span>
              )}
              {anyMissingSgReason && (
                <span className="rounded-full bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 px-2 py-0.5 text-[11px] font-semibold text-rose-600 dark:text-rose-300 whitespace-nowrap">
                  {t('lecOverview.meeting.sgOverHint')}
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {errors.length > 0 && (
        <div role="alert" className="p-3 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
          <div className="font-bold mb-1">{t('lecOverview.meeting.fixFirst')}</div>
          <ul className="list-disc ml-4">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}

      <LeaderSessionTable sections={sections} grouping={grouping} visibleQueue={visibleQueue} onOpenReqs={setOpenReqs} stockOf={stockOf} rows={rows} />

      {/* Sticky bottom action bar matching SelectionBar / ReviewBatchBar */}
      <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 bg-slate-900 text-white dark:bg-white dark:text-slate-900 px-4 py-2.5 rounded-2xl shadow-2xl flex items-center gap-2.5 text-xs">
        <button
          type="button"
          onClick={copyBriefing}
          disabled={!agenda.length}
          className="px-3 py-1.5 rounded-lg bg-slate-800 dark:bg-slate-100 hover:bg-slate-700 dark:hover:bg-slate-200 font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
        >
          <ClipboardCopy className="w-3.5 h-3.5" /> {t('lecOverview.meeting.copyBriefing')}
        </button>
        <button
          type="button"
          onClick={() => {
            const table = agendaRows(agenda, session, demandLabel, stockOf);
            const hints = Object.fromEntries((table[0] ?? []).map((h, i) => [i, `Review field: ${h} (read-only).`]));
            download(stampedFileName(`${sessionCode}-leader-review`, 'xlsx'), table, 'Leader review', { columnHints: true, hints });
          }}
          disabled={!agenda.length}
          title={t('lecOverview.downloadAgenda')}
          className="px-3 py-1.5 rounded-lg bg-slate-800 dark:bg-slate-100 hover:bg-slate-700 dark:hover:bg-slate-200 font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60"
        >
          <Download className="w-3.5 h-3.5" /> {t('common.export')}
        </button>
        {canRecord && (
          <button
            type="button"
            onClick={record}
            disabled={!inSession.length}
            className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
          >
            {t('lecOverview.meeting.recordSession', { n: inSession.length })}
          </button>
        )}
      </div>
    </section>
  );
};
