import React, { useEffect, useState } from 'react';
import { ShieldCheck, ShieldX, Ban, Loader2, UserCheck } from 'lucide-react';
import { RunRecord } from '../../types';
import { opsClient, RunApprovals } from '../../api/client';

interface ApprovalPanelProps {
  run: RunRecord;
  onChanged?: () => void;
}

const ACTIVE_STATUSES = new Set(['pending', 'running', 'waiting_approval']);

/**
 * Human-in-the-loop controls for a run: approve / reject waiting approval
 * steps and cancel active runs. Decisions are attributed server-side to the
 * API consumer, and the engine checks the step's assignee list.
 */
export const ApprovalPanel: React.FC<ApprovalPanelProps> = ({ run, onChanged }) => {
  const [approvals, setApprovals] = useState<RunApprovals | null>(null);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    if (run.status === 'waiting_approval') {
      opsClient.getRunApprovals(run.run_id).then((a) => {
        if (!cancelled) setApprovals(a);
      });
    } else {
      setApprovals(null);
    }
    return () => {
      cancelled = true;
    };
  }, [run.run_id, run.status]);

  if (!ACTIVE_STATUSES.has(run.status)) return null;

  const decide = async (stepId: string, decision: 'approve' | 'reject') => {
    setBusy(`${stepId}:${decision}`);
    setError(null);
    try {
      await opsClient.decideApproval(run.run_id, stepId, decision, comment);
      setComment('');
      onChanged?.();
    } catch (err: any) {
      setError(err.message || 'Decision failed');
    } finally {
      setBusy(null);
    }
  };

  const cancel = async () => {
    setBusy('cancel');
    setError(null);
    try {
      await opsClient.cancelRun(run.run_id);
      onChanged?.();
    } catch (err: any) {
      setError(err.message || 'Cancel failed');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="bg-slate-900 border border-purple-500/30 rounded-xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-purple-300">
          <UserCheck className="w-4 h-4" />
          {run.status === 'waiting_approval' ? 'Approval required' : 'Run in progress'}
        </div>
        <button
          onClick={cancel}
          disabled={busy !== null}
          className="px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-zinc-200 border border-zinc-700 rounded-lg text-xs font-semibold flex items-center gap-1.5"
        >
          {busy === 'cancel' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Ban className="w-3.5 h-3.5" />}
          Cancel run
        </button>
      </div>

      {approvals?.pending.map((p) => (
        <div key={p.step_id} className="bg-slate-950 border border-slate-800 rounded-lg p-3 space-y-2">
          <div className="text-xs text-slate-300">
            Step <code className="font-mono text-purple-300">{p.step_id}</code>
            {p.message ? <> — {p.message}</> : null}
          </div>
          <div className="text-[11px] text-slate-500 flex flex-wrap gap-3">
            <span>Assignees: {p.assignees.length ? p.assignees.join(', ') : 'any approver'}</span>
            {p.waiting_since && <span>Waiting since: {new Date(p.waiting_since).toLocaleString()}</span>}
            {p.timeout_sec ? (
              <span>
                Timeout: {Math.round(p.timeout_sec / 3600)}h → {p.on_timeout ?? 'reject'}
              </span>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Comment (optional)"
              maxLength={2000}
              className="flex-1 min-w-[200px] bg-slate-900 border border-slate-700 rounded-md px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-purple-500"
            />
            <button
              onClick={() => decide(p.step_id, 'approve')}
              disabled={busy !== null}
              className="px-3 py-1.5 bg-emerald-600/20 hover:bg-emerald-600/30 disabled:opacity-50 text-emerald-300 border border-emerald-600/40 rounded-lg text-xs font-semibold flex items-center gap-1.5"
            >
              <ShieldCheck className="w-3.5 h-3.5" /> Approve
            </button>
            <button
              onClick={() => decide(p.step_id, 'reject')}
              disabled={busy !== null}
              className="px-3 py-1.5 bg-red-600/20 hover:bg-red-600/30 disabled:opacity-50 text-red-300 border border-red-600/40 rounded-lg text-xs font-semibold flex items-center gap-1.5"
            >
              <ShieldX className="w-3.5 h-3.5" /> Reject
            </button>
          </div>
        </div>
      ))}

      {error && <div className="text-xs text-red-400">{error}</div>}
    </div>
  );
};
