import React from 'react';
import { qcodeStatusLabels, type UiLang } from '../../utils/qcodeStatusLabels';
import type { Verdict, VerdictReason, VerdictResult } from '../../utils/qcodeVerdict';

const VERDICT_CLASS: Record<Verdict, string> = {
  OK: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-900',
  WARNING: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-900',
  BLOCKED: 'bg-rose-100 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-900',
  UNCHECKED: 'bg-slate-50 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700',
};

const VERDICT_ICON: Record<Verdict, string> = { OK: '✔', WARNING: '⚠', BLOCKED: '⛔', UNCHECKED: '⏳' };

export function verdictLabel(verdict: Verdict | 'ALL', lang: UiLang): string {
  const l = qcodeStatusLabels(lang);
  return l[`verdict${verdict}` as const];
}

export function reasonLabels(result: VerdictResult, lang: UiLang): string[] {
  const l = qcodeStatusLabels(lang);
  return result.reasons.map((r) => l[`reason${r}` as const]);
}

/** Verdict of a Q-code with its primary reason (+N for additional reasons). */
export const VerdictBadge: React.FC<{
  result: VerdictResult;
  lang: UiLang;
  onClick?: (primaryReason?: VerdictReason) => void;
  showReasons?: boolean;
}> = ({ result, lang, onClick, showReasons = true }) => {
  const reasons = reasonLabels(result, lang);
  const primaryReason = result.reasons[0];
  const summaryText =
    reasons.length > 1 ? `${reasons[0]} (+${reasons.length - 1})` : reasons[0] ?? '';
  const label = `${VERDICT_ICON[result.verdict]} ${verdictLabel(result.verdict, lang)}`;
  const cls = `inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[11px] font-bold whitespace-nowrap ${VERDICT_CLASS[result.verdict]}`;
  const handleClick = onClick
    ? (e: React.MouseEvent) => {
        e.stopPropagation();
        onClick(primaryReason);
      }
    : undefined;
  return (
    <div className="min-w-0" data-verdict={result.verdict}>
      {handleClick ? (
        <button
          type="button"
          onClick={handleClick}
          title={reasons.join(' · ') || undefined}
          className={`${cls} hover:ring-2 hover:ring-blue-300 focus-visible:ring-2 focus-visible:ring-blue-500 outline-none`}
        >
          {label}
        </button>
      ) : (
        <span className={cls} title={reasons.join(' · ') || undefined}>
          {label}
        </span>
      )}
      {showReasons && summaryText && (
        handleClick ? (
          <button
            type="button"
            onClick={handleClick}
            title={reasons.join(' · ')}
            className="mt-0.5 block text-left text-[10px] leading-tight text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:underline truncate max-w-full"
          >
            {summaryText}
          </button>
        ) : (
          <div className="mt-0.5 text-[10px] leading-tight text-slate-500 dark:text-slate-400 truncate">
            {summaryText}
          </div>
        )
      )}
    </div>
  );
};
