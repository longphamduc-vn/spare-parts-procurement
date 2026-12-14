import React, { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useLanguage } from '../../../context/LanguageContext';
import { opsRunPath } from '../../../routes/config';
import { opsApi } from '../../../services/opsApi';
import type { RunRecord, StepRunRecord } from '../../../types/ops';
import { IDLE_POLL_MS, pollMsFor } from '../../../utils/runStatus';
import { Tabs } from '../../common/Tabs';
import { DagVisualizer } from '../../ops/DagVisualizer';
import { LogConsole } from '../../ops/LogConsole';
import { RunHeader } from '../../ops/RunHeader';
import { StepDetailInspector } from '../../ops/StepDetailInspector';
import { WireDebugger } from '../../ops/WireDebugger';
import { usePolling } from '../../ops/usePolling';
import { codeBlock, emptyBox, panel, sectionTitle } from '../../ops/styles';
import { ApprovalPanel } from './ApprovalPanel';
import { OpsLoadError, OpsLoading } from './OpsStates';
import { RunActions } from './RunActions';
import { useOpsLoad } from './useOpsLoad';

type Panel = 'step' | 'wire' | 'log' | 'io';
const SWITCHER_RUNS = 20;

/** The step to show first: the failed one, else the first. */
export function defaultStepId(steps: readonly StepRunRecord[]): string {
  return (steps.find((s) => s.status === 'failed') ?? steps[0])?.step_id ?? '';
}

/** Without a run in the URL: open the newest one. */
const LatestRun: React.FC = () => {
  const { t } = useLanguage();
  const latest = useOpsLoad((token) => opsApi.runs(token, { limit: 1 }), []);
  const run = latest.data?.items[0];
  if (run) return <Navigate to={opsRunPath(run.run_id)} replace />;
  if (latest.error) return <OpsLoadError error={latest.error} />;
  if (latest.loading || !latest.data) return <OpsLoading />;
  return <div className={emptyBox}>{t('ops.runs.empty', 'No runs recorded yet.')}</div>;
};

const InputsOutputs: React.FC<{ run: RunRecord }> = ({ run }) => {
  const { t } = useLanguage();
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <section className="space-y-2"><h4 className={sectionTitle}>{t('ops.run.inputs', 'Inputs')}</h4><pre className={codeBlock}>{JSON.stringify(run.inputs, null, 2)}</pre></section>
      <section className="space-y-2"><h4 className={sectionTitle}>{t('ops.run.outputs', 'Outputs')}</h4><pre className={codeBlock}>{JSON.stringify(run.outputs, null, 2)}</pre></section>
      {run.error && (
        <section className="space-y-2 lg:col-span-2"><h4 className={sectionTitle}>{t('ops.run.error', 'Error')}</h4><pre className={codeBlock}>{JSON.stringify(run.error, null, 2)}</pre></section>
      )}
    </div>
  );
};

const RunDetail: React.FC<{ run: RunRecord; steps: StepRunRecord[]; logs: string }> = ({ run, steps, logs }) => {
  const { t } = useLanguage();
  const [panelId, setPanelId] = useState<Panel>('step');
  const [stepId, setStepId] = useState(() => defaultStepId(steps));
  // A new run (or its first steps) picks its own step; polling the same run keeps the user's pick.
  useEffect(() => {
    if (!steps.some((s) => s.step_id === stepId)) setStepId(defaultStepId(steps));
  }, [run.run_id, steps, stepId]);
  const step = steps.find((s) => s.step_id === stepId);
  const isFailed = step?.status === 'failed' || run.status === 'failed';
  const panels: { id: Panel; label: string }[] = [
    { id: 'step', label: t('ops.run.panelStep', 'Step') },
    { id: 'wire', label: t('ops.run.panelWire', 'Network call') },
    { id: 'log', label: t('ops.run.panelLog', 'Log') },
    { id: 'io', label: t('ops.run.panelIo', 'Inputs & outputs') },
  ];
  return (
    <>
      <section className={`${panel} p-4`}>
        <DagVisualizer steps={steps} selectedStepId={stepId} onSelectStep={setStepId} />
      </section>
      <section className={`${panel} p-4 space-y-4`}>
        <Tabs<Panel> tabs={panels} active={panelId} onChange={setPanelId} ariaLabel={t('ops.tab.run', 'Run')} />
        {panelId === 'step' && <StepDetailInspector stepId={stepId} step={step} logs={logs} />}
        {panelId === 'wire' && <WireDebugger stepId={stepId} step={step} logs={logs} isFailed={isFailed} />}
        {panelId === 'log' && <LogConsole logs={logs} runId={run.run_id} />}
        {panelId === 'io' && <InputsOutputs run={run} />}
      </section>
    </>
  );
};

/** One run: header, steps, and the step / network / log / data panels. Polled while it moves. */
const RunInspector: React.FC<{ runId: string }> = ({ runId }) => {
  const navigate = useNavigate();
  const [status, setStatus] = useState<string | undefined>(undefined);
  // Bumped after an action, to read the run again at once.
  const [changes, setChanges] = useState(0);
  const changed = () => setChanges((n) => n + 1);
  const tick = usePolling(pollMsFor(status));
  const idleTick = usePolling(IDLE_POLL_MS);
  const run = useOpsLoad((token) => opsApi.run(token, runId), [runId, tick, changes]);
  const steps = useOpsLoad((token) => opsApi.steps(token, runId), [runId, tick, changes]);
  const logs = useOpsLoad((token) => opsApi.logs(token, runId), [runId, tick, changes]);
  const recent = useOpsLoad((token) => opsApi.runs(token, { limit: SWITCHER_RUNS }), [idleTick]);
  const current = run.data?.run_id === runId ? run.data : null;
  useEffect(() => setStatus(current?.status), [current?.status]);

  const error = run.error || steps.error || logs.error;
  if (!current) return error ? <OpsLoadError error={error} /> : <OpsLoading />;
  return (
    <div className="space-y-4">
      <OpsLoadError error={error} />
      <RunHeader run={current} runs={recent.data?.items ?? []} onSelectRun={(id) => navigate(opsRunPath(id))}
        actions={<RunActions run={current} onChanged={changed} />} />
      <ApprovalPanel run={current} onChanged={changed} />
      <RunDetail
        key={runId}
        run={current}
        steps={steps.data ?? []}
        logs={logs.data?.run_id === runId ? logs.data.text : ''}
      />
    </div>
  );
};

export const RunInspectorTab: React.FC<{ runId?: string }> = ({ runId }) =>
  runId ? <RunInspector runId={runId} /> : <LatestRun />;
