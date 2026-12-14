import React from 'react';
import { useLanguage } from '../../context/LanguageContext';
import type { StepProgress } from '../../types/ops';

/** Progress of a long step (foreach): "done / total", failed items in rose. */
export const StepProgressBar: React.FC<{ progress?: StepProgress | null }> = ({ progress }) => {
  const { t } = useLanguage();
  if (!progress || !progress.total) return null;
  const pct = Math.min(100, Math.round((progress.done / progress.total) * 100));
  return (
    <div className="mt-1.5" title={t('ops.step.itemsDone', { done: progress.done, total: progress.total })}>
      <div className="flex justify-between text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mb-0.5">
        <span>
          {progress.done}/{progress.total}
          {progress.failed > 0 && (
            <span className="text-rose-700 dark:text-rose-400"> · {t('ops.step.itemsFailed', { count: progress.failed })}</span>
          )}
        </span>
        <span>{pct}%</span>
      </div>
      <progress
        value={progress.done}
        max={progress.total}
        className="w-full h-1.5 rounded-full overflow-hidden appearance-none [&::-webkit-progress-bar]:bg-slate-200 dark:[&::-webkit-progress-bar]:bg-slate-800 [&::-webkit-progress-value]:bg-blue-600 [&::-moz-progress-bar]:bg-blue-600"
      />
    </div>
  );
};
