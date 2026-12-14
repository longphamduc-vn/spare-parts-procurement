import React, { useMemo } from 'react';
import { AlertTriangle, Settings, Terminal } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { formatSyncTime } from '../../utils/itemSync';
import type { StepRunRecord } from '../../types/ops';
import { RunStatusBadge } from './RunStatusBadge';
import { StepOutputsCard } from './StepOutputsCard';
import { CopyButton } from './CopyButton';
import { logLineClass } from './LogConsole';
import { stepLogsOf, tabularOf } from './stepInspect';
import { chip, codeBlock, emptyBox, errorBox, muted, sectionTitle } from './styles';

const asText = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value, null, 2));

const StepParams: React.FC<{ params: unknown }> = ({ params }) => {
  const { t } = useLanguage();
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between">
        <span className={sectionTitle}><Settings className="w-3.5 h-3.5" />{t('ops.step.params', 'Parameters')}</span>
        {Boolean(params) && <CopyButton text={asText(params)} title={t('ops.step.copyParams', 'Copy the parameters')} />}
      </div>
      {params ? <pre className={codeBlock}>{asText(params)}</pre>
        : <div className={emptyBox}>{t('ops.step.noParams', 'The log does not show this step\'s parameters.')}</div>}
    </section>
  );
};

/** One step: its status, error, outputs, parameters and its own log lines. */
export const StepDetailInspector: React.FC<{ stepId: string; step?: StepRunRecord; logs: string }> = ({ stepId, step, logs }) => {
  const { t } = useLanguage();
  const { stepLogs, stepParams, stepType } = useMemo(() => stepLogsOf(logs, stepId), [stepId, logs]);
  const tabular = useMemo(() => tabularOf(step?.outputs), [step?.outputs]);

  if (!step) return <div className={emptyBox}>{t('ops.step.pick', 'Pick a step above to see its outputs, parameters and log lines.')}</div>;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-mono font-bold text-sm text-slate-900 dark:text-slate-100">{step.step_id}</span>
        <span className={chip}>{stepType}</span>
        <RunStatusBadge status={step.status} />
        <span className={muted}>
          {t('ops.step.facts', { latency: step.latency_ms, attempts: step.attempt || 1 })}
          {step.completed_at && ` · ${formatSyncTime(step.completed_at)}`}
        </span>
      </div>

      {step.status === 'failed' && step.error && (
        <div className={`${errorBox} flex items-start gap-2`}>
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <pre className="font-mono text-[11px] whitespace-pre-wrap break-all">{JSON.stringify(step.error, null, 2)}</pre>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <StepOutputsCard step={step} tabular={tabular} />
        <StepParams params={stepParams} />
      </div>

      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <span className={sectionTitle}>
            <Terminal className="w-3.5 h-3.5" />{t('ops.step.logLines', { count: stepLogs.length })}
          </span>
          {stepLogs.length > 0 && <CopyButton text={stepLogs.join('\n')} title={t('ops.step.copyLog', 'Copy these log lines')} />}
        </div>
        {stepLogs.length > 0 ? (
          <div className={`${codeBlock} max-h-60 space-y-0.5`}>
            {stepLogs.map((line, i) => <div key={i} className={logLineClass(line)}>{line}</div>)}
          </div>
        ) : (
          <div className={emptyBox}>{t('ops.step.noLog', 'No log lines name this step.')}</div>
        )}
      </section>
    </div>
  );
};
