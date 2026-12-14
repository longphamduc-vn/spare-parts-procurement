import React, { useState } from 'react';
import { ShieldCheck, ShieldX, UserCheck } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { usePermissions } from '../../../hooks/usePermissions';
import { opsApi } from '../../../services/opsApi';
import type { PendingApproval, RunRecord } from '../../../types/ops';
import { formatSyncTime } from '../../../utils/itemSync';
import { buttonClass, inputClass } from '../../common/Drawer';
import { muted, panel, sectionTitle } from '../../ops/styles';
import { OpsLoadError } from './OpsStates';
import { useOpsAction } from './useOpsAction';
import { useOpsLoad } from './useOpsLoad';

const SECONDS_PER_HOUR = 3600;

const Gate: React.FC<{ runId: string; gate: PendingApproval; onDecided: () => void }> = ({ runId, gate, onDecided }) => {
  const { t } = useLanguage();
  const can = usePermissions();
  const { busy, act } = useOpsAction();
  const [comment, setComment] = useState('');
  const locked = can.runOps ? undefined : t('ops.action.superAdminOnly', 'Only super admins may do this.');
  const decide = async (decision: 'approve' | 'reject') => {
    const r = await act(decision, (token) => opsApi.decide(token, runId, gate.step_id, decision, comment), {
      done: () => (decision === 'approve' ? t('ops.approval.approved', { step: gate.step_id }) : t('ops.approval.rejected', { step: gate.step_id })),
    });
    if (r) {
      setComment('');
      onDecided();
    }
  };
  return (
    <div className="space-y-2 pt-3 first:pt-0">
      <div className="text-xs text-slate-700 dark:text-slate-200">
        <span className="font-mono font-bold">{gate.step_id}</span>{gate.message ? ` — ${gate.message}` : ''}
      </div>
      <div className={`${muted} flex flex-wrap gap-x-3`}>
        <span>{t('ops.approval.assignees', { who: gate.assignees.length ? gate.assignees.join(', ') : t('ops.approval.anyone', 'anyone') })}</span>
        {gate.waiting_since && <span>{t('ops.approval.since', { at: formatSyncTime(gate.waiting_since) })}</span>}
        {gate.timeout_sec ? <span>{t('ops.approval.timeout', { hours: Math.round(gate.timeout_sec / SECONDS_PER_HOUR), then: gate.on_timeout ?? 'reject' })}</span> : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input value={comment} onChange={(e) => setComment(e.target.value)} maxLength={1700} className={`${inputClass} flex-1 min-w-[12rem] w-auto`}
          placeholder={t('ops.approval.comment', 'Comment (optional)')} aria-label={t('ops.approval.comment', 'Comment (optional)')} />
        <button type="button" onClick={() => decide('approve')} disabled={busy !== null || Boolean(locked)} title={locked}
          className="px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-50 inline-flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5" />{t('ops.approval.approve', 'Approve')}
        </button>
        <button type="button" onClick={() => decide('reject')} disabled={busy !== null || Boolean(locked)} title={locked} className={buttonClass.danger}>
          <ShieldX className="w-3.5 h-3.5" />{t('ops.approval.reject', 'Reject')}
        </button>
      </div>
    </div>
  );
};

/** Steps of the run waiting for a human decision; the decision is recorded as the logged-in user's. */
export const ApprovalPanel: React.FC<{ run: RunRecord; onChanged: () => void }> = ({ run, onChanged }) => {
  const { t } = useLanguage();
  const waiting = run.status === 'waiting_approval';
  const approvals = useOpsLoad(waiting ? (token) => opsApi.approvals(token, run.run_id) : null, [run.run_id, run.status]);
  if (!waiting) return null;
  const pending = approvals.data?.run_id === run.run_id ? approvals.data.pending : [];
  return (
    <section className={`${panel} p-4 space-y-3 border-amber-300 dark:border-amber-800`}>
      <h3 className={sectionTitle}><UserCheck className="w-4 h-4" />{t('ops.approval.title', 'Waiting for approval')}</h3>
      <OpsLoadError error={approvals.error} />
      <div className="divide-y divide-slate-100 dark:divide-slate-800">
        {pending.map((gate) => <Gate key={gate.step_id} runId={run.run_id} gate={gate} onDecided={onChanged} />)}
      </div>
    </section>
  );
};
