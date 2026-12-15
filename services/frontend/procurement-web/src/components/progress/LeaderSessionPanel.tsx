import React, { useMemo, useReducer, useState } from 'react';
import { usePermissions } from '../../hooks/usePermissions';
import { useNavigate } from 'react-router-dom';
import { settingsPathForTab } from '../../routes/config';
import { ClipboardCopy, Download } from 'lucide-react';
import { useProcurement } from '../../context/ProcurementContext';
import { useLanguage } from '../../context/LanguageContext';
import { usePersistentState } from '../../hooks/usePersistentState';
import { SgMonthCard } from './SgMonthCard';
import { TEAM_KEY, emptySgMonth, sessionTeams, sgOverview, type SgMonth, reasonGroupsByProcess } from '../../utils/sgTarget';
import { useSgStore } from '../../hooks/useSgStore';
import { useToast } from '../common/Toast';
import { buttonClass } from '../common/Drawer';
import { lookupQCode } from '../../data/nexacroItems';
import { downloadCsv } from '../../utils/csv';
import { Fold, OverviewPanels, ReasonMatrix, groupName, totalOf } from './ReasonMatrix';
import { SgSummary } from './LecOverview';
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
  type SessionDecision,
} from '../../utils/leaderReview';
import { AgendaFilterCard, LeaderSessionHeader, type Meeting } from './LeaderSessionHeader';
import { LeaderSessionTable, type SessionRows } from './LeaderSessionTable';
import { processLabel, toggled, usd } from './leaderSessionFormat';
import { useAgendaFilters } from './useAgendaFilters';

const meetingReducer = (m: Meeting, patch: Partial<Meeting>): Meeting => ({ ...m, ...patch });

export const LeaderSessionPanel: React.FC = () => {
  const { requisitions, currentTeam, teamsList, demandReasons, recordLeaderSession } = useProcurement();
  const notify = useToast();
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
  const [folds, setFolds] = usePersistentState<{ overview?: boolean; sg?: boolean }>('ops_procurement_leader_collapsed', {});
  const [sgStore, setSgStore] = useSgStore();
  // SG of one team at a time: the LEC's own team first.
  const [sgTeam, setSgTeam] = useState<string>(currentTeam);

  const { date, leader } = meeting;
  const sessionCode = meeting.code || defaultSessionCode(date);
  const demandLabel = (c: string) => demandReasons.find((d) => d.code === c)?.label ?? c;
  const groupLabel = (c: string) => groupName(c, t);
  const queueTotal = totalOf(queue);
  const { visibleQueue, grouping } = filters;
  const inSession = visibleQueue.filter((r) => !excluded.has(r.id));
  const agenda = buildAgenda(inSession, undefined, lookupQCode);
  const sections = useMemo(() => agendaSections(visibleQueue, grouping, lookupQCode), [visibleQueue, grouping]);
  const month = date.slice(0, 7);
  const teamName = (id: string) => teamsList.find((tm) => tm.id === id)?.name ?? (id || '—');
  const sgTeams = [...new Set([sgTeam, ...teamsList.map((tm) => tm.id), ...sessionTeams(inSession)])].map((id) => ({ id, name: teamName(id) }));
  const sgOf = (team: string) =>
    sgOverview(month, team, requisitions, inSession, decisions, sgStore[month]?.[team], teamsList.find((tm) => tm.id === team)?.assignedProcesses ?? []);
  const sg = sgOf(sgTeam);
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
      notify(`Briefing of ${agenda.length} items copied`);
    } catch {
      notify('The browser blocked the clipboard: download the agenda instead');
    }
  };

  const record = () => {
    // Every team in the session: over its department or a process target needs the reason first.
    const missing = sessionTeams(inSession).flatMap((team) =>
      sgOf(team).missingReasons.map((k) => {
        const what = k === TEAM_KEY ? teamName(team) : `${teamName(team)} · ${processLabel(k)}`;
        return t('lecOverview.overSgTarget', { what, month });
      }),
    );
    if (missing.length) {
      setErrors(missing);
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
    notify(`${sessionCode} recorded: ${APPROVE} approved, ${CHANGES} sent back for changes, ${REJECT} rejected`);
  };

  if (!queue.length) {
    return (
      <div className="p-8 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-500 dark:text-slate-400">
        No requisitions are waiting for the leader review. LEC sends them here with “Pass to leader review”.
      </div>
    );
  }

  return (
    <section className="space-y-4" aria-label="Leader review session">
      <LeaderSessionHeader
        meeting={meeting}
        sessionCode={sessionCode}
        onMeeting={setMeeting}
        canRecord={canRecord}
        summary={summary}
        coverable={coverable}
        exceptions={exceptions}
        groupLabel={groupLabel}
      />

      {/* The whole picture, as in the appraisal preparation: process x reason group and the SG, foldable and pinnable. */}
      <OverviewPanels pinKey="ops_procurement_leader_pinned">
        <Fold
          title={t('lecOverview.matrixTitle')}
          open={!folds.overview}
          onToggle={() => setFolds((f) => ({ ...f, overview: !f.overview }))}
          summary={`${queueTotal.count} ${t('lecOverview.reqShort')} · ${usd(queueTotal.amount)}${queueTotal.over ? ` · ${t('lecOverview.overCount', { n: queueTotal.over })}` : ''}`}
        >
          <ReasonMatrix
            queue={queue}
            label="Leader review overview"
            onOpen={(r) => setOpenReqs((prev) => new Set(prev).add(r.id))}
            process={filters.processFilter.size === 1 ? [...filters.processFilter][0] : 'ALL'}
            reason={filters.reasonFilter.size === 1 ? [...filters.reasonFilter][0] : 'ALL'}
            onPick={filters.pick}
          />
        </Fold>
        <Fold title={`SG ${sg.month}`} open={!folds.sg} onToggle={() => setFolds((f) => ({ ...f, sg: !f.sg }))} summary={<SgSummary {...sg.total} />}>
          <SgMonthCard
            overview={sg}
            groups={reasonGroupsByProcess(inSession, sgTeam)}
            teams={sgTeams}
            onTeam={setSgTeam}
            canEdit={perms.editSg}
            processLabel={processLabel}
            onOpenTargets={() => navigate(settingsPathForTab('SG_TARGETS'))}
            onReason={(proc, text) =>
              updateSg((m) => {
                m.overReasons[proc] = text;
              })
            }
            bare
          />
        </Fold>
      </OverviewPanels>

      <AgendaFilterCard filters={filters} groupLabel={groupLabel} />

      <LeaderSessionTable sections={sections} grouping={grouping} visibleQueue={visibleQueue} onOpenReqs={setOpenReqs} stockOf={stockOf} rows={rows} />

      {errors.length > 0 && (
        <div role="alert" className="p-3 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
          <div className="font-bold mb-1">Nothing was recorded. Fix these first:</div>
          <ul className="list-disc ml-4">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <button type="button" onClick={copyBriefing} className={buttonClass.secondary} disabled={!agenda.length}>
          <ClipboardCopy className="w-3.5 h-3.5" /> Copy briefing
        </button>
        <button
          type="button"
          onClick={() => downloadCsv(`${sessionCode}-leader-review.csv`, agendaRows(agenda, session, demandLabel, stockOf))}
          className={buttonClass.secondary}
          disabled={!agenda.length}
        >
          <Download className="w-3.5 h-3.5" /> {t('lecOverview.downloadAgenda')}
        </button>
        {canRecord && (
          <button type="button" onClick={record} className={buttonClass.primary} disabled={!inSession.length}>
            Record session ({inSession.length})
          </button>
        )}
      </div>
    </section>
  );
};
