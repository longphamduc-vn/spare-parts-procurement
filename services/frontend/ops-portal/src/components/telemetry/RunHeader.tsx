import { useState } from 'react';
import { CheckCircle2, Clock, RefreshCw, RotateCcw, Trash2, XCircle } from 'lucide-react';
import type { RunRecord } from '../../types';
import { StatusBadge } from '../common/StatusBadge';
import { RunOrigin } from './RunOrigin';

interface RunActionsProps {
  onOpenReplay: () => void;
  onClearLogs?: () => Promise<void> | void;
  onReloadWorkflows?: () => Promise<unknown> | void;
}

export interface RunHeaderProps extends RunActionsProps {
  run: RunRecord;
  runs: RunRecord[];
  onSelectRun?: (runId: string) => void;
}

/** Reload workflows, clear this run's logs (asks first), replay. */
function RunActions({ onOpenReplay, onClearLogs, onReloadWorkflows }: RunActionsProps) {
  const [isConfirmingClearHeader, setIsConfirmingClearHeader] = useState<boolean>(false);
  const [isClearingHeader, setIsClearingHeader] = useState<boolean>(false);
  const [isReloadingWorkflows, setIsReloadingWorkflows] = useState<boolean>(false);

  const handleReload = async () => {
    if (!onReloadWorkflows || isReloadingWorkflows) return;
    setIsReloadingWorkflows(true);
    try {
      await onReloadWorkflows();
    } finally {
      setIsReloadingWorkflows(false);
    }
  };

  return (
    <div className="flex items-center gap-2">
      {onReloadWorkflows && (
        <button
          onClick={handleReload}
          disabled={isReloadingWorkflows}
          className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 border border-slate-700 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition"
          title="Reload all YAML workflow definitions from disk without server restart"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${isReloadingWorkflows ? 'animate-spin' : ''}`} />
          {isReloadingWorkflows ? 'Reloading...' : 'Reload Workflows'}
        </button>
      )}

      {onClearLogs && (
        isConfirmingClearHeader ? (
          <div className="flex items-center gap-1.5 bg-red-950/80 border border-red-800 px-2.5 py-1 rounded-lg">
            <span className="text-xs text-red-300 font-medium">Clear logs for this run?</span>
            <button
              onClick={async () => {
                setIsClearingHeader(true);
                try {
                  await onClearLogs();
                } finally {
                  setIsClearingHeader(false);
                  setIsConfirmingClearHeader(false);
                }
              }}
              disabled={isClearingHeader}
              className="px-2 py-0.5 bg-red-600 hover:bg-red-500 text-white rounded text-xs font-bold transition"
            >
              {isClearingHeader ? 'Clearing...' : 'Yes, Delete'}
            </button>
            <button
              onClick={() => setIsConfirmingClearHeader(false)}
              className="px-2 py-0.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded text-xs transition"
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            onClick={() => setIsConfirmingClearHeader(true)}
            className="px-3 py-1.5 bg-slate-800 hover:bg-red-950/60 hover:text-red-300 text-slate-300 rounded-lg text-xs font-semibold flex items-center gap-1.5 border border-slate-700 transition"
            title="Clear execution log for this run"
          >
            <Trash2 className="w-3.5 h-3.5 text-red-400" />
            Clear Logs
          </button>
        )
      )}

      <button
        onClick={onOpenReplay}
        className="px-3 py-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow-sm transition"
      >
        <RotateCcw className="w-3.5 h-3.5" />
        Replay from Failed Step (Resume)
      </button>
    </div>
  );
}

/** The run's id, status, workflow, start, origin and duration, with a run switcher and actions. */
export function RunHeader({ run, runs, onSelectRun, ...actions }: RunHeaderProps) {
  const durationMs =
    run.started_at && run.completed_at
      ? Math.max(0, new Date(run.completed_at).getTime() - new Date(run.started_at).getTime())
      : null;

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4 shadow-sm">
      <div className="flex items-center gap-3">
        <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800">
          {run.status === 'failed' ? (
            <XCircle className="w-6 h-6 text-red-400" />
          ) : run.status === 'success' ? (
            <CheckCircle2 className="w-6 h-6 text-emerald-400" />
          ) : (
            <Clock className="w-6 h-6 text-blue-400 animate-spin" />
          )}
        </div>
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-base font-bold text-slate-100 font-mono">{run.run_id}</span>
            <StatusBadge status={run.status} />
            <span className="text-xs text-slate-400 font-mono">
              wf: <strong className="text-blue-300">{run.workflow_name}</strong>
            </span>

            {runs && runs.length > 1 && onSelectRun && (
              <div className="ml-2 flex items-center gap-1.5 bg-slate-950 px-2 py-0.5 rounded-lg border border-slate-800">
                <span className="text-[11px] text-slate-500 font-sans">Switch Run:</span>
                <select
                  value={run.run_id}
                  onChange={(e) => onSelectRun(e.target.value)}
                  className="bg-transparent text-slate-200 font-mono text-xs focus:outline-none cursor-pointer max-w-[280px] truncate"
                >
                  {runs.map((r) => (
                    <option key={r.run_id} value={r.run_id} className="bg-slate-900 text-slate-200">
                      {r.run_id} — {r.workflow_name} ({r.status})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
          <div className="text-xs text-slate-400 mt-1 flex flex-wrap items-center gap-2">
            <span>Started: {run.started_at ? new Date(run.started_at).toLocaleTimeString('en-US') : '--'}</span>
            <span className="text-slate-700">•</span>
            <span className="inline-flex items-center gap-1.5">
              Started by: <RunOrigin run={run} />
            </span>
            <span className="text-slate-700">•</span>
            <span>
              Duration:{' '}
              <span className="text-amber-400 font-mono font-bold">
                {durationMs !== null ? `${durationMs.toLocaleString()} ms` : '--'}
              </span>
            </span>
          </div>
        </div>
      </div>

      <RunActions {...actions} />
    </div>
  );
}
