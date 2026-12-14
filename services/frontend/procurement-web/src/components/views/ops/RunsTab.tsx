import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Trash2 } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { usePermissions } from '../../../hooks/usePermissions';
import { opsRunPath } from '../../../routes/config';
import { opsApi } from '../../../services/opsApi';
import type { RunRecord, WorkflowSummary } from '../../../types/ops';
import { formatSyncTime } from '../../../utils/itemSync';
import { IDLE_POLL_MS, RUN_STATUSES, runStatusKey } from '../../../utils/runStatus';
import { DataTable, type Column } from '../../common/DataTable';
import { buttonClass } from '../../common/Drawer';
import { RunOrigin, runOriginText } from '../../ops/RunOrigin';
import { RunStatusBadge } from '../../ops/RunStatusBadge';
import { runDurationMs } from '../../ops/RunHeader';
import { usePolling } from '../../ops/usePolling';
import { input, muted } from '../../ops/styles';
import { OpsLoadError, OpsLoading } from './OpsStates';
import { useOpsAction } from './useOpsAction';
import { useOpsLoad } from './useOpsLoad';

/** ops-workflow's page size limit. */
const PAGE = 100;

function useColumns(): Column<RunRecord>[] {
  const { t } = useLanguage();
  return useMemo(() => [
    {
      key: 'workflow', header: t('ops.runs.workflow', 'Workflow'), value: (r) => r.workflow_name,
      render: (r) => (
        <span className="block min-w-0">
          <span className="block font-semibold truncate" title={r.workflow_name}>{r.workflow_name}</span>
          <span className={`${muted} font-mono`}>{r.run_id}</span>
        </span>
      ),
    },
    { key: 'origin', header: t('ops.runs.origin', 'Started by'), value: runOriginText, render: (r) => <RunOrigin run={r} /> },
    { key: 'status', header: t('ops.runs.status', 'Status'), value: (r) => r.status, render: (r) => <RunStatusBadge status={r.status} /> },
    {
      key: 'started', header: t('ops.runs.started', 'Started'), value: (r) => r.started_at ?? r.created_at,
      render: (r) => <span className="font-mono tabular-nums">{formatSyncTime(r.started_at ?? r.created_at)}</span>,
    },
    {
      key: 'duration', header: t('ops.runs.duration', 'Duration'), align: 'right', value: (r) => runDurationMs(r),
      render: (r) => { const ms = runDurationMs(r); return <span className="font-mono tabular-nums">{ms === null ? '—' : `${ms.toLocaleString()} ms`}</span>; },
    },
  ], [t]);
}

interface RunFiltersProps {
  status: string;
  workflow: string;
  onStatus: (s: string) => void;
  onWorkflow: (w: string) => void;
  workflows: WorkflowSummary[];
  total?: number;
  shown?: number;
  children: React.ReactNode;
}

/** Status and workflow filters (applied by the engine), the count, then the list action. */
const RunFilters: React.FC<RunFiltersProps> = ({ status, workflow, onStatus, onWorkflow, workflows, total, shown, children }) => {
  const { t } = useLanguage();
  return (
    <>
      <select value={status} onChange={(e) => onStatus(e.target.value)} className={input} aria-label={t('ops.runs.status', 'Status')}>
        <option value="">{t('ops.runs.allStatuses', 'All statuses')}</option>
        {RUN_STATUSES.map((s) => <option key={s} value={s}>{t(runStatusKey(s), s)}</option>)}
      </select>
      <select value={workflow} onChange={(e) => onWorkflow(e.target.value)} className={input} aria-label={t('ops.runs.workflow', 'Workflow')}>
        <option value="">{t('ops.runs.allWorkflows', 'All workflows')}</option>
        {workflows.map((w) => <option key={w.name} value={w.name}>{w.name}</option>)}
      </select>
      {total !== undefined && <span className={muted}>{t('ops.runs.count', { shown: shown ?? 0, total })}</span>}
      {children}
    </>
  );
};

/** Delete every run and log of the engine, after asking. */
const DeleteAllRuns: React.FC<{ total: number; onDeleted: () => void }> = ({ total, onDeleted }) => {
  const { t } = useLanguage();
  const can = usePermissions();
  const { busy, act } = useOpsAction();
  const deleteAll = async () => {
    const r = await act('all', (token) => opsApi.deleteAll(token), {
      confirm: {
        title: t('ops.runs.deleteAllTitle', 'Delete every run?'),
        message: t('ops.runs.deleteAllMsg', { total }),
        danger: true,
        confirmLabel: t('ops.action.delete', 'Delete'),
      },
      done: (res) => t('ops.runs.deletedAll', { runs: res.deleted_count ?? 0, logs: res.deleted_logs_count ?? 0 }),
    });
    if (r) onDeleted();
  };
  return (
    <button type="button" onClick={deleteAll} disabled={busy !== null || !can.runOps || !total}
      title={can.runOps ? t('ops.runs.deleteAllHint', 'Delete every run and log of ops-workflow') : t('ops.action.superAdminOnly', 'Only super admins may do this.')}
      className={buttonClass.danger}>
      <Trash2 className="w-3.5 h-3.5" />{t('ops.runs.deleteAll', 'Delete all runs')}
    </button>
  );
};

/** Every run, newest first, filtered by status and workflow on the engine. */
export const RunsTab: React.FC = () => {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [status, setStatus] = useState('');
  const [workflow, setWorkflow] = useState('');
  const [cleared, setCleared] = useState(0);
  const tick = usePolling(IDLE_POLL_MS);
  const runs = useOpsLoad((token) => opsApi.runs(token, { status, workflow_name: workflow, limit: PAGE }), [status, workflow, tick, cleared]);
  const workflows = useOpsLoad((token) => opsApi.workflows(token), []);
  const columns = useColumns();
  const filters = (
    <RunFilters status={status} workflow={workflow} onStatus={setStatus} onWorkflow={setWorkflow}
      workflows={workflows.data ?? []} total={runs.data?.total} shown={runs.data?.items.length}>
      <DeleteAllRuns total={runs.data?.total ?? 0} onDeleted={() => setCleared((n) => n + 1)} />
    </RunFilters>
  );
  return (
    <div className="space-y-3">
      <OpsLoadError error={runs.error} />
      {!runs.data && runs.loading ? <OpsLoading /> : runs.data && (
        <DataTable<RunRecord>
          rows={runs.data.items}
          columns={columns}
          rowKey={(r) => r.run_id}
          ariaLabel={t('ops.tab.runs', 'Runs')}
          searchPlaceholder={t('ops.runs.search', 'Find a run, workflow, user or action')}
          toolbar={filters}
          onRowClick={(r) => navigate(opsRunPath(r.run_id))}
          emptyText={status || workflow ? t('ops.runs.noMatch', 'No run matches the filters.') : t('ops.runs.empty', 'No runs recorded yet.')}
        />
      )}
    </div>
  );
};
