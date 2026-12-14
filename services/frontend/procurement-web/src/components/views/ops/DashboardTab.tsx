import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Activity, AlertTriangle, CalendarDays, CheckCircle2, Gauge } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { opsPath, opsRunPath } from '../../../routes/config';
import { opsApi } from '../../../services/opsApi';
import type { RunRecord, WorkflowSummary } from '../../../types/ops';
import { formatSyncTime } from '../../../utils/itemSync';
import { IDLE_POLL_MS, isRunActive } from '../../../utils/runStatus';
import { MetricCard } from '../../ops/MetricCard';
import { RunOrigin } from '../../ops/RunOrigin';
import { RunStatusBadge } from '../../ops/RunStatusBadge';
import { runDurationMs } from '../../ops/RunHeader';
import { usePolling } from '../../ops/usePolling';
import { emptyBox, muted, panel, sectionTitle } from '../../ops/styles';
import { OpsLoadError, OpsLoading } from './OpsStates';
import { useOpsLoad } from './useOpsLoad';

const RECENT_RUNS = 50;
const SHOWN_RUNS = 8;

export interface RunFigures {
  total: number;
  active: number;
  failed: number;
  succeeded: number;
  /** Percent of succeeded runs, one decimal; null without runs. */
  successRate: number | null;
  /** Mean duration of the ended runs in ms; null when none ended. */
  avgMs: number | null;
}

/** The dashboard's figures over the recent runs. */
export function runFigures(runs: readonly RunRecord[]): RunFigures {
  const succeeded = runs.filter((r) => r.status === 'success').length;
  const durations = runs.map(runDurationMs).filter((d): d is number => d !== null && d > 0);
  return {
    total: runs.length,
    active: runs.filter((r) => isRunActive(r.status)).length,
    failed: runs.filter((r) => r.status === 'failed').length,
    succeeded,
    successRate: runs.length ? Math.round((succeeded / runs.length) * 1000) / 10 : null,
    avgMs: durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : null,
  };
}

/** The error of a failed run in one line. */
export function runErrorText(run: RunRecord): string {
  const error = run.error;
  if (!error) return '';
  if (typeof error.message === 'string') return error.message;
  if (Array.isArray(error.failed_steps)) return error.failed_steps.join(', ');
  return JSON.stringify(error);
}

const Figures: React.FC<{ runs: RunRecord[]; workflows: WorkflowSummary[] }> = ({ runs, workflows }) => {
  const { t } = useLanguage();
  const f = runFigures(runs);
  const cron = workflows.filter((w) => w.trigger_type === 'cron');
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
      <MetricCard title={t('ops.dash.runs', 'Recent runs')} value={f.total} icon={<Activity className="w-4 h-4" />}
        subtitle={t('ops.dash.runsSub', { active: f.active, failed: f.failed })} />
      <MetricCard title={t('ops.dash.success', 'Succeeded')} value={f.successRate === null ? '—' : `${f.successRate}%`}
        icon={<CheckCircle2 className="w-4 h-4" />} subtitle={t('ops.dash.successSub', { ok: f.succeeded, failed: f.failed })} />
      <MetricCard title={t('ops.dash.duration', 'Mean duration')} value={f.avgMs === null ? '—' : `${f.avgMs.toLocaleString()} ms`}
        icon={<Gauge className="w-4 h-4" />} subtitle={t('ops.dash.durationSub', 'Of the ended runs')} />
      <MetricCard title={t('ops.dash.cron', 'Scheduled workflows')} value={cron.length} icon={<CalendarDays className="w-4 h-4" />}
        subtitle={cron.map((w) => w.name).join(', ') || t('ops.dash.noCron', 'None scheduled')} />
    </div>
  );
};

const LatestFailure: React.FC<{ run: RunRecord }> = ({ run }) => {
  const { t } = useLanguage();
  const navigate = useNavigate();
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl text-xs bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300">
      <span className="flex items-start gap-2 min-w-0">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
        <span className="min-w-0">
          <strong>{t('ops.dash.lastFailure', { workflow: run.workflow_name })}</strong>{' '}
          <span className="font-mono">{run.run_id}</span>
          <span className="block truncate" title={runErrorText(run)}>{runErrorText(run)}</span>
        </span>
      </span>
      <button type="button" onClick={() => navigate(opsRunPath(run.run_id))}
        className="px-3 py-1.5 rounded-lg text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white">
        {t('ops.dash.inspect', 'Inspect')}
      </button>
    </div>
  );
};

const RecentRuns: React.FC<{ runs: RunRecord[] }> = ({ runs }) => {
  const { t } = useLanguage();
  const navigate = useNavigate();
  return (
    <section className={`${panel} p-4 space-y-3`}>
      <div className="flex items-center justify-between">
        <h3 className={sectionTitle}>{t('ops.dash.recent', 'Latest runs')}</h3>
        <button type="button" onClick={() => navigate(opsPath('runs'))} className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline">
          {t('ops.dash.allRuns', 'All runs')}
        </button>
      </div>
      {runs.length === 0 ? (
        <div className={emptyBox}>{t('ops.runs.empty', 'No runs recorded yet.')}</div>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {runs.slice(0, SHOWN_RUNS).map((r) => (
            <li key={r.run_id}>
              <button type="button" onClick={() => navigate(opsRunPath(r.run_id))}
                className="w-full grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_auto_auto] items-center gap-3 py-2 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800/60 rounded-lg px-2">
                <span className="min-w-0">
                  <span className="block font-semibold text-slate-800 dark:text-slate-200 truncate">{r.workflow_name}</span>
                  <span className={`${muted} font-mono`}>{r.run_id}</span>
                </span>
                <RunOrigin run={r} compact />
                <span className={`${muted} font-mono tabular-nums`}>{formatSyncTime(r.started_at ?? r.created_at)}</span>
                <RunStatusBadge status={r.status} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

/** Figures over the recent runs, the latest failure and the latest runs. */
export const DashboardTab: React.FC = () => {
  const tick = usePolling(IDLE_POLL_MS);
  const runs = useOpsLoad((token) => opsApi.runs(token, { limit: RECENT_RUNS }), [tick]);
  const workflows = useOpsLoad((token) => opsApi.workflows(token), []);
  const items = runs.data?.items ?? [];
  const failed = items.find((r) => r.status === 'failed');
  return (
    <div className="space-y-4">
      <OpsLoadError error={runs.error || workflows.error} />
      {!runs.data && runs.loading ? <OpsLoading /> : (
        <>
          <Figures runs={items} workflows={workflows.data ?? []} />
          {failed && <LatestFailure run={failed} />}
          {runs.data && <RecentRuns runs={items} />}
        </>
      )}
    </div>
  );
};
