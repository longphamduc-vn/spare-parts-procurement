import React from 'react';
import { Bot, Clock3, User } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import type { Translate } from '../../i18n/translate';
import type { RunRecord } from '../../types/ops';

type Origin = Pick<RunRecord, 'actor_id' | 'actor_name' | 'consumer_id' | 'trigger'>;

/** Who started a run: the user (actor), the system (cron, replay...) or the key that called. */
export function runStartedBy(run: Origin, t: Translate): string {
  if (run.actor_name || run.actor_id) return run.actor_name || run.actor_id || '';
  if (run.trigger && run.trigger !== 'api') return t('ops.origin.system', 'system');
  return run.consumer_id ? t('ops.origin.key', { key: run.consumer_id }) : '—';
}

/** Text the run filters search: user, action, screen, trigger. */
export function runOriginText(run: RunRecord): string {
  return [run.actor_id, run.actor_name, run.action, run.screen, run.trigger, run.consumer_id]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

/** Two lines: who (user or system) and the trigger, then the action and the screen. */
export const RunOrigin: React.FC<{ run: RunRecord; compact?: boolean }> = ({ run, compact = false }) => {
  const { t } = useLanguage();
  const isUser = Boolean(run.actor_name || run.actor_id);
  const Icon = isUser ? User : run.trigger === 'cron' ? Clock3 : Bot;
  return (
    <div className="min-w-0" data-testid="run-origin">
      <div className="flex items-center gap-1.5 min-w-0">
        <Icon className="w-3.5 h-3.5 shrink-0 text-slate-400" />
        <span
          className={`truncate text-xs ${isUser ? 'font-semibold text-slate-800 dark:text-slate-200' : 'text-slate-500 dark:text-slate-400'}`}
          title={run.actor_id ? `ssoId: ${run.actor_id}` : undefined}
        >
          {runStartedBy(run, t)}
        </span>
        <span
          title={t('ops.origin.trigger', 'How the run was started')}
          className="px-1.5 rounded-full text-[10px] font-mono bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
        >
          {run.trigger || 'api'}
        </span>
      </div>
      {(run.action || (!compact && run.screen)) && (
        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5" title={[run.action, run.screen].filter(Boolean).join(' · ')}>
          {run.action || '—'}
          {run.screen && <span className="font-mono"> · {run.screen}</span>}
        </div>
      )}
    </div>
  );
};
