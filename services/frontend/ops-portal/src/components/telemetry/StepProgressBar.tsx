import type { StepProgress } from '../../types';

/** Thin progress bar for a long step (foreach): "done / total", failed items in red. */
export function StepProgressBar({ progress, compact = false }: { progress?: StepProgress | null; compact?: boolean }) {
  if (!progress || !progress.total) return null;
  const pct = Math.min(100, Math.round((progress.done / progress.total) * 100));
  return (
    <div className={compact ? 'mt-1.5' : 'mt-2 max-w-sm'} title={`${progress.done}/${progress.total} items`}>
      <div className="flex justify-between text-[10px] font-mono text-slate-400 mb-0.5">
        <span>
          {progress.done}/{progress.total}
          {progress.failed > 0 && <span className="text-red-400"> · {progress.failed} failed</span>}
        </span>
        <span>{pct}%</span>
      </div>
      <div className="h-1.5 rounded bg-slate-800 overflow-hidden">
        <div className="h-full bg-blue-500 transition-all duration-500" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
