import React from 'react';
import { ArrowRight, Bell, ChevronLeft, ChevronRight, Code2, Database, Server, UserCheck } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import type { Translate } from '../../i18n/translate';
import type { JsonValue, StepRunRecord } from '../../types/ops';
import { RunStatusBadge } from './RunStatusBadge';
import { StepProgressBar } from './StepProgressBar';
import { typeFromId } from './wireParse';
import { emptyBox, iconButton, muted } from './styles';

const TYPE_ICON: Record<string, React.ReactNode> = {
  transform: <Code2 className="w-3.5 h-3.5" />,
  join: <Code2 className="w-3.5 h-3.5" />,
  db_upsert: <Database className="w-3.5 h-3.5" />,
  notify: <Bell className="w-3.5 h-3.5" />,
  approval: <UserCheck className="w-3.5 h-3.5" />,
  call: <Server className="w-3.5 h-3.5" />,
};

const stepType = (stepId: string) => (stepId.includes('approval') ? 'approval' : typeFromId(stepId));

/** "12 items", "3 keys": what a step's outputs hold, for its card. */
export function outputSummary(outputs: JsonValue | undefined, t: Translate): string | null {
  if (outputs === null || outputs === undefined) return null;
  if (Array.isArray(outputs)) return t('ops.dag.items', { count: outputs.length });
  if (typeof outputs !== 'object') return t('ops.dag.value', 'a value');
  const keys = Object.keys(outputs);
  const only = keys.length === 1 ? outputs[keys[0]] : undefined;
  if (Array.isArray(only)) return `${only.length} ${keys[0]}`;
  return t('ops.dag.keys', { count: keys.length });
}

interface DagVisualizerProps {
  steps: StepRunRecord[];
  selectedStepId: string;
  onSelectStep: (stepId: string) => void;
}

const StepCard: React.FC<{ step: StepRunRecord; index: number; selected: boolean; onSelect: () => void }> = ({
  step, index, selected, onSelect,
}) => {
  const { t } = useLanguage();
  const failed = step.status === 'failed';
  const summary = outputSummary(step.outputs, t);
  const type = stepType(step.step_id);
  const ring = selected
    ? 'ring-2 ring-blue-600 border-blue-600'
    : failed
      ? 'border-rose-300 dark:border-rose-800'
      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700';
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={`text-left rounded-xl p-3 w-60 border bg-surface dark:bg-slate-900 transition-colors ${ring} ${step.status === 'skipped' ? 'opacity-60' : ''}`}
    >
      <div className={`flex items-center justify-between ${muted}`}>
        <span className="inline-flex items-center gap-1 font-mono">{TYPE_ICON[type] ?? TYPE_ICON.call}{type}</span>
        <span className="font-mono tabular-nums">#{index + 1} · {step.latency_ms > 0 ? `${step.latency_ms} ms` : '—'}</span>
      </div>
      <div className="mt-1 font-bold text-sm text-slate-900 dark:text-slate-100 truncate" title={step.step_id}>{step.step_id}</div>
      <StepProgressBar progress={step.progress} />
      <div className="mt-2 flex items-center justify-between gap-2">
        <RunStatusBadge status={step.status} />
        {summary && <span className={`${muted} truncate`} title={summary}>{summary}</span>}
      </div>
    </button>
  );
};

/** The steps of a run in order, as cards; one is selected for the panels below. */
export const DagVisualizer: React.FC<DagVisualizerProps> = ({ steps, selectedStepId, onSelectStep }) => {
  const { t } = useLanguage();
  if (steps.length === 0) return <div className={emptyBox}>{t('ops.dag.empty', 'No steps recorded for this run yet.')}</div>;
  const index = Math.max(0, steps.findIndex((s) => s.step_id === selectedStepId));
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs">
        <span className="text-slate-600 dark:text-slate-300">
          {t('ops.dag.stepOf', { n: index + 1, total: steps.length })}{' '}
          <span className="font-mono font-bold text-slate-900 dark:text-slate-100">{steps[index].step_id}</span>
        </span>
        <span className="flex items-center gap-1">
          <button type="button" className={iconButton} disabled={index === 0} onClick={() => onSelectStep(steps[index - 1].step_id)}
            title={t('ops.dag.prev', 'Previous step')} aria-label={t('ops.dag.prev', 'Previous step')}>
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button type="button" className={iconButton} disabled={index >= steps.length - 1} onClick={() => onSelectStep(steps[index + 1].step_id)}
            title={t('ops.dag.next', 'Next step')} aria-label={t('ops.dag.next', 'Next step')}>
            <ChevronRight className="w-4 h-4" />
          </button>
        </span>
      </div>
      <div className="overflow-x-auto py-1">
        <div className="flex items-center gap-2 min-w-max px-1">
          {steps.map((step, i) => (
            <React.Fragment key={step.step_id}>
              <StepCard step={step} index={i} selected={i === index} onSelect={() => onSelectStep(step.step_id)} />
              {i < steps.length - 1 && <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />}
            </React.Fragment>
          ))}
        </div>
      </div>
    </div>
  );
};
