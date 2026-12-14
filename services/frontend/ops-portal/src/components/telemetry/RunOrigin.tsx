import { Bot, Clock3, User } from 'lucide-react';
import type { RunRecord } from '../../types';

/** Who started a run: the user (actor) and what they did, or the system (cron, replay...). */
export function runStartedBy(run: Pick<RunRecord, 'actor_id' | 'actor_name' | 'consumer_id' | 'trigger'>): string {
  if (run.actor_name || run.actor_id) return run.actor_name || run.actor_id || '';
  if (run.trigger && run.trigger !== 'api') return 'system';
  return run.consumer_id ? `key: ${run.consumer_id}` : '--';
}

/** Text searched by the run filters: user, action, screen, trigger. */
export function runOriginText(run: RunRecord): string {
  return [run.actor_id, run.actor_name, run.action, run.screen, run.trigger, run.consumer_id]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

const TRIGGER_STYLE: Record<string, string> = {
  api: 'bg-blue-950/60 text-blue-300 border-blue-800/70',
  cron: 'bg-violet-950/60 text-violet-300 border-violet-800/70',
  replay: 'bg-amber-950/60 text-amber-300 border-amber-800/70',
};

export function TriggerBadge({ trigger }: { trigger?: string }) {
  const t = trigger || 'api';
  return (
    <span
      title="How the run was started"
      className={`inline-flex items-center px-1.5 py-px rounded border text-[10px] font-semibold font-mono ${
        TRIGGER_STYLE[t] ?? 'bg-slate-800 text-slate-300 border-slate-700'
      }`}
    >
      {t}
    </span>
  );
}

/** Two lines: who (user or system) + trigger, then the action and the screen. */
export function RunOrigin({ run, compact = false }: { run: RunRecord; compact?: boolean }) {
  const isUser = Boolean(run.actor_name || run.actor_id);
  const Icon = isUser ? User : run.trigger === 'cron' ? Clock3 : Bot;
  return (
    <div className="min-w-0 font-sans" data-testid="run-origin">
      <div className="flex items-center gap-1.5 min-w-0">
        <Icon className={`w-3.5 h-3.5 shrink-0 ${isUser ? 'text-sky-400' : 'text-slate-500'}`} />
        <span
          className={`truncate text-xs ${isUser ? 'text-slate-200 font-semibold' : 'text-slate-400'}`}
          title={run.actor_id ? `ssoId: ${run.actor_id}` : undefined}
        >
          {runStartedBy(run)}
        </span>
        <TriggerBadge trigger={run.trigger} />
      </div>
      {(run.action || (!compact && run.screen)) && (
        <div className="text-[11px] text-slate-400 truncate mt-0.5" title={[run.action, run.screen].filter(Boolean).join(' · ')}>
          {run.action || '--'}
          {run.screen && <span className="text-slate-500 font-mono"> · {run.screen}</span>}
        </div>
      )}
    </div>
  );
}
