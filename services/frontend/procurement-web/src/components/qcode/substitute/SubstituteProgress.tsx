import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Loader2 } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import type { SubstituteAnswer } from '../../../services/assistantApi';
import { needsRegistering } from './substituteExcel';
import type { SubstituteCard } from './useSubstituteSearch';

const MS_PER_SECOND = 1000;
const chip = 'inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold whitespace-nowrap';

/** Seconds since `startedAt`, ticking each second while it is set. */
function useElapsed(startedAt?: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!startedAt) return;
    const id = window.setInterval(() => setNow(Date.now()), MS_PER_SECOND);
    return () => window.clearInterval(id);
  }, [startedAt]);
  return startedAt ? Math.max(0, Math.round((now - startedAt) / MS_PER_SECOND)) : 0;
}

export interface ProgressCounts {
  total: number;
  done: number;
  failed: number;
  busy?: SubstituteCard;
}

export function progressCounts(cards: readonly SubstituteCard[]): ProgressCounts {
  return {
    total: cards.length,
    done: cards.filter((c) => c.status === 'done').length,
    failed: cards.filter((c) => c.status === 'error').length,
    busy: cards.find((c) => c.status === 'busy'),
  };
}

/** The run at a glance: a bar, how many codes are answered or failed, and which one is asked now. */
export const ProgressSummary: React.FC<{ cards: readonly SubstituteCard[] }> = ({ cards }) => {
  const { t } = useLanguage();
  const { total, done, failed, busy } = progressCounts(cards);
  const finished = done + failed;
  const percent = total ? Math.round((finished / total) * 100) : 0;
  return (
    <div className="space-y-1.5 text-[11px]">
      <div
        role="progressbar"
        aria-label={t('substituteAi.progressLabel')}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={finished}
        className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden"
      >
        <div className="h-full rounded-full bg-blue-600 transition-all" style={{ width: `${percent}%` }} />
      </div>
      <div className="flex items-center justify-between gap-2 text-slate-600 dark:text-slate-300">
        <span className="font-semibold tabular-nums">
          {t('substituteAi.progress', { done: finished, total })}
          {failed > 0 && <span className="ml-2 text-rose-600 dark:text-rose-300">{t('substituteAi.progressFailed', { n: failed })}</span>}
        </span>
        <span className="truncate">
          {busy ? t('substituteAi.progressAsking', { code: busy.part.item_code }) : finished === total ? t('substituteAi.progressAllDone') : ''}
        </span>
      </div>
    </div>
  );
};

/** Where one code stands: its place in line, seconds asked so far, or how long it took. */
export const StatusChip: React.FC<{ card: SubstituteCard; place: number }> = ({ card, place }) => {
  const { t } = useLanguage();
  const elapsed = useElapsed(card.status === 'busy' ? card.startedAt : undefined);
  if (card.status === 'busy') {
    return (
      <span className={`${chip} bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300`}>
        <Loader2 className="w-3 h-3 animate-spin" /> {t('substituteAi.status.busy', { s: elapsed })}
      </span>
    );
  }
  if (card.status === 'done') {
    return (
      <span className={`${chip} bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300`}>
        <CheckCircle2 className="w-3 h-3" /> {t('substituteAi.status.done', { s: card.seconds ?? 0 })}
      </span>
    );
  }
  if (card.status === 'error') {
    return (
      <span className={`${chip} bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300`}>
        <AlertTriangle className="w-3 h-3" /> {t('substituteAi.status.error')}
      </span>
    );
  }
  return (
    <span className={`${chip} bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300`}>
      <Clock className="w-3 h-3" /> {t('substituteAi.status.waiting', { n: place })}
    </span>
  );
};

/** An answered code in one line: how many models, how many EMS has, how many to register. */
export const DoneSummary: React.FC<{ answer: SubstituteAnswer }> = ({ answer }) => {
  const { t } = useLanguage();
  const inEms = answer.candidates.filter((c) => c.codes.length > 0).length;
  const toRegister = answer.candidates.filter(needsRegistering).length;
  return (
    <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
      {t('substituteAi.doneSummary', { n: answer.candidates.length, inEms, toRegister })}
    </p>
  );
};
