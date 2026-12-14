import React from 'react';
import { useLanguage } from '../../context/LanguageContext';
import { formatSyncTime } from '../../utils/itemSync';
import type { RunRecord } from '../../types/ops';
import { RunOrigin } from './RunOrigin';
import { RunStatusBadge } from './RunStatusBadge';
import { input, muted, panel } from './styles';

export interface RunHeaderProps {
  run: RunRecord;
  /** Recent runs, to switch to another one. */
  runs: RunRecord[];
  onSelectRun: (runId: string) => void;
  /** The run's actions (replay, cancel...), on the right. */
  actions?: React.ReactNode;
}

/** Milliseconds from start to end, or null while the run has not ended. */
export function runDurationMs(run: Pick<RunRecord, 'started_at' | 'completed_at'>): number | null {
  if (!run.started_at || !run.completed_at) return null;
  return Math.max(0, new Date(run.completed_at).getTime() - new Date(run.started_at).getTime());
}

/** The run's id, status, workflow, start, origin and duration, with a run switcher. */
export const RunHeader: React.FC<RunHeaderProps> = ({ run, runs, onSelectRun, actions }) => {
  const { t } = useLanguage();
  const duration = runDurationMs(run);
  const others = runs.some((r) => r.run_id === run.run_id) ? runs : [run, ...runs];
  return (
    <div className={`${panel} p-4 flex flex-wrap items-start justify-between gap-4`}>
      <div className="space-y-1.5 min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-base font-bold font-mono text-slate-900 dark:text-slate-100">{run.run_id}</span>
          <RunStatusBadge status={run.status} />
          <span className="text-xs font-mono text-slate-600 dark:text-slate-300">{run.workflow_name}</span>
          {others.length > 1 && (
            <select value={run.run_id} onChange={(e) => onSelectRun(e.target.value)} className={`${input} max-w-[18rem] font-mono`}
              aria-label={t('ops.run.switch', 'Switch run')} title={t('ops.run.switch', 'Switch run')}>
              {others.map((r) => <option key={r.run_id} value={r.run_id}>{r.run_id} — {r.workflow_name}</option>)}
            </select>
          )}
        </div>
        <div className={`${muted} flex flex-wrap items-center gap-x-3 gap-y-1`}>
          <span>{t('ops.run.started', { at: formatSyncTime(run.started_at ?? null) })}</span>
          <span>{t('ops.run.duration', { ms: duration === null ? '—' : duration.toLocaleString() })}</span>
          <RunOrigin run={run} />
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
};
