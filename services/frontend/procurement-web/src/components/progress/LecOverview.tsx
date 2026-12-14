import React, { useState } from 'react';
import { usePermissions } from '../../hooks/usePermissions';
import { useNavigate } from 'react-router-dom';
import { useProcurement } from '../../context/ProcurementContext';
import { useLanguage } from '../../context/LanguageContext';
import { usePersistentState } from '../../hooks/usePersistentState';
import { useSgStore } from '../../hooks/useSgStore';
import { settingsPathForTab } from '../../routes/config';
import { reasonGroupsByProcess, sgOverview } from '../../utils/sgTarget';
import type { RequisitionItem } from '../../types/requisition';
import { SgMonthCard } from './SgMonthCard';
import { Fold, OverviewPanels, ReasonMatrix, groupName, processLabel, totalOf, usd } from './ReasonMatrix';

const COLLAPSE_KEY = 'ops_procurement_prep_collapsed';

interface Props {
  /** Open requisitions of the LEC workbench (before the process / reason filters). */
  queue: RequisitionItem[];
  process: string;
  onProcess: (p: string) => void;
  reason: string;
  onReason: (r: string) => void;
  /** Opens a requisition (from the over purchase detail). */
  onOpen?: (r: RequisitionItem) => void;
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
 * The whole picture for the LEC before the leader review: what is open per process and per LEC
 * reason group (amount, over purchases) and the month spend against the team SG. A cell filters
 * the list below, where LEC groups the reasons and marks over purchases.
 */
export const LecOverview: React.FC<Props> = ({ queue, process, onProcess, reason, onReason, onOpen }) => {
  const { requisitions, currentTeam, teamsList } = useProcurement();
  const canEditTargets = usePermissions().editSg;
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [store] = useSgStore();
  const [team, setTeam] = useState(currentTeam);
  const [folded, setFolded] = usePersistentState<{ overview?: boolean; sg?: boolean }>(COLLAPSE_KEY, {});
  const toggle = (k: 'overview' | 'sg') => setFolded((f) => ({ ...f, [k]: !f[k] }));
  const month = new Date().toISOString().slice(0, 7);
  const total = totalOf(queue);
  const sg = sgOverview(month, team, requisitions, queue, {}, store[month]?.[team], teamsList.find((t) => t.id === team)?.assignedProcesses ?? []);
  const teams = [...new Set([team, ...teamsList.map((t) => t.id)])].map((id) => ({ id, name: teamsList.find((t) => t.id === id)?.name ?? (id || '—') }));

  return (
    <OverviewPanels pinKey="ops_procurement_prep_pinned">
      <Fold
        title={t('lecOverview.matrixTitle')}
        open={!folded.overview}
        onToggle={() => toggle('overview')}
        summary={
          <>
            {total.count} {t('lecOverview.reqShort')} · {usd(total.amount)}
            {total.over > 0 && ` · ${t('lecOverview.overCount', { n: total.over })}`}
            {(process !== 'ALL' || reason !== 'ALL') && (
              <span className="ml-1 font-semibold text-blue-600">
                · {t('lecOverview.filter')}: {[process !== 'ALL' && processLabel(process), reason !== 'ALL' && groupName(reason, t)].filter(Boolean).join(' / ')}
              </span>
            )}
          </>
        }
      >
        <ReasonMatrix
          queue={queue}
          process={process}
          reason={reason}
          onOpen={onOpen}
          onPick={(p, r) => {
            onProcess(p);
            onReason(r);
          }}
        />
      </Fold>
      <Fold title={`SG ${month}`} open={!folded.sg} onToggle={() => toggle('sg')} summary={<SgSummary {...sg.total} />}>
        <SgMonthCard
          overview={sg}
          teams={teams}
          onTeam={setTeam}
          canEdit={canEditTargets}
          processLabel={processLabel}
          onOpenTargets={() => navigate(settingsPathForTab('SG_TARGETS'))}
          onReason={() => undefined}
          readOnly
          bare
          groups={reasonGroupsByProcess(queue, team)}
        />
      </Fold>
    </OverviewPanels>
  );
};
