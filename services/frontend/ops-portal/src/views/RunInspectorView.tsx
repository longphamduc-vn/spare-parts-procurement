import React, { useState, useRef, useEffect } from 'react';
import {
  Bolt,
  Terminal,
  Code2,
  Clock,
  CheckCircle2,
  XCircle,
  Layers,
} from 'lucide-react';
import { RunRecord, StepRunRecord } from '../types';
import { DagVisualizer } from '../components/dag/DagVisualizer';
import { WireDebugger } from '../components/telemetry/WireDebugger';
import { LogConsole } from '../components/telemetry/LogConsole';
import { StepDetailInspector } from '../components/telemetry/StepDetailInspector';
import { RunHeader } from '../components/telemetry/RunHeader';
import { ApprovalPanel } from '../components/telemetry/ApprovalPanel';
import { opsClient } from '../api/client';

interface RunInspectorViewProps {
  run: RunRecord;
  runs?: RunRecord[];
  onSelectRun?: (runId: string) => void;
  steps: StepRunRecord[];
  logs: string;
  onOpenReplay: () => void;
  onClearLogs?: () => Promise<void> | void;
  onReloadWorkflows?: () => Promise<any> | void;
  onRunChanged?: () => void;
}

export const RunInspectorView: React.FC<RunInspectorViewProps> = ({
  run,
  runs = [],
  onSelectRun,
  steps,
  logs,
  onOpenReplay,
  onClearLogs,
  onReloadWorkflows,
  onRunChanged,
}) => {
  const [selectedStepId, setSelectedStepId] = useState<string>(
    steps.find((s) => s.status === 'failed')?.step_id || steps[0]?.step_id || ''
  );
  const [activeTab, setActiveTab] = useState<'step_details' | 'wire' | 'logs' | 'context' | 'retries'>('step_details');
  const [localLogs, setLocalLogs] = useState<string>('');

  // Fallback: auto-fetch logs if parent passed empty string
  useEffect(() => {
    if (!logs && run.run_id) {
      opsClient.getRunLogs(run.run_id).then((l) => setLocalLogs(l))
        .catch((err) => setLocalLogs(`Could not read the logs of this run: ${err instanceof Error ? err.message : String(err)}`));
    }
  }, [logs, run.run_id]);

  const effectiveLogs = logs || localLogs;

  // Automatically switch selected step ONLY when active run ID changes (prevents snap-back on polling)
  const prevRunIdRef = useRef<string>(run.run_id);
  useEffect(() => {
    if (prevRunIdRef.current !== run.run_id) {
      prevRunIdRef.current = run.run_id;
      if (steps.length > 0) {
        const failed = steps.find((s) => s.status === 'failed');
        setSelectedStepId(failed ? failed.step_id : steps[0].step_id);
      }
    } else if (!selectedStepId && steps.length > 0) {
      const failed = steps.find((s) => s.status === 'failed');
      setSelectedStepId(failed ? failed.step_id : steps[0].step_id);
    }
  }, [run.run_id, steps, selectedStepId]);

  const selectedStep = steps.find((s) => s.step_id === selectedStepId);
  const isFailed = selectedStep?.status === 'failed' || run.status === 'failed';

  return (
    <div className="space-y-4">
      <RunHeader
        run={run}
        runs={runs}
        onSelectRun={onSelectRun}
        onOpenReplay={onOpenReplay}
        onClearLogs={onClearLogs}
        onReloadWorkflows={onReloadWorkflows}
      />

      <ApprovalPanel run={run} onChanged={onRunChanged} />

      {/* Visual DAG Diagram */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-5 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h3 className="font-bold text-sm text-slate-200">
              Interactive Execution DAG Flow
            </h3>
            <span className="text-[11px] text-slate-400">
              (Click on any step to inspect Wire Telemetry and runtime payload)
            </span>
          </div>
          <div className="text-xs font-mono text-slate-400">
            Inspecting Step: <span className="text-blue-400 font-bold">{selectedStepId}</span>
          </div>
        </div>

        <DagVisualizer
          steps={steps}
          selectedStepId={selectedStepId}
          onSelectStep={(id) => setSelectedStepId(id)}
        />
      </div>

      {/* Telemetry & Debugging Split Section */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden shadow-sm">
        {/* Navigation Tabs */}
        <div className="bg-slate-950 px-4 py-2 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <button
              onClick={() => setActiveTab('step_details')}
              className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition ${
                activeTab === 'step_details'
                  ? 'bg-blue-600/20 text-blue-400 border border-blue-500/30'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Layers className="w-3.5 h-3.5 text-blue-400" />
              Step Details & Outputs
            </button>

            <button
              onClick={() => setActiveTab('wire')}
              className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition ${
                activeTab === 'wire'
                  ? 'bg-blue-600/20 text-blue-400 border border-blue-500/30'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Bolt className="w-3.5 h-3.5 text-amber-400" />
              Wire Telemetry (Nexacro XML)
            </button>

            <button
              onClick={() => setActiveTab('logs')}
              className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition ${
                activeTab === 'logs'
                  ? 'bg-blue-600/20 text-blue-400 border border-blue-500/30'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Terminal className="w-3.5 h-3.5" />
              Console Log Stream
            </button>

            <button
              onClick={() => setActiveTab('context')}
              className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition ${
                activeTab === 'context'
                  ? 'bg-blue-600/20 text-blue-400 border border-blue-500/30'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              Run Global Inputs/Outputs
            </button>

            <button
              onClick={() => setActiveTab('retries')}
              className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition ${
                activeTab === 'retries'
                  ? 'bg-blue-600/20 text-blue-400 border border-blue-500/30'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              Step Execution & Retries ({selectedStep?.attempt ?? 1} attempt{selectedStep?.attempt !== 1 ? 's' : ''})
            </button>
          </div>

          <span className="text-xs font-mono text-slate-400">
            Selected: <span className="text-slate-200 font-bold">{selectedStepId || '--'}</span>
          </span>
        </div>

        {/* Tab Content */}
        <div className="p-4">
          {activeTab === 'step_details' && (
            <StepDetailInspector
              stepId={selectedStepId}
              step={selectedStep}
              logs={effectiveLogs}
              isFailed={isFailed}
            />
          )}

          {activeTab === 'wire' && (
            <WireDebugger
              stepId={selectedStepId}
              step={selectedStep}
              logs={effectiveLogs}
              isFailed={isFailed}
            />
          )}

          {activeTab === 'logs' && (
            <LogConsole logs={effectiveLogs} runId={run.run_id} onClearLogs={onClearLogs} />
          )}

          {activeTab === 'context' && (
            <div className="space-y-4 font-mono text-xs">
              <div>
                <div className="text-slate-300 font-sans font-semibold mb-1">
                  Run Input Parameters (Inputs Context):
                </div>
                <pre className="p-3 bg-slate-950 rounded-lg border border-slate-800 text-blue-300 overflow-x-auto">
                  {JSON.stringify(run.inputs, null, 2)}
                </pre>
              </div>

              <div>
                <div className="text-slate-300 font-sans font-semibold mb-1">
                  Run Output Data (Outputs):
                </div>
                <pre className="p-3 bg-slate-950 rounded-lg border border-slate-800 text-emerald-400 overflow-x-auto">
                  {JSON.stringify(run.outputs, null, 2)}
                </pre>
              </div>
            </div>
          )}

          {activeTab === 'retries' && (
            <div className="space-y-3 text-xs">
              {!selectedStep ? (
                <div className="p-6 text-center text-slate-500">
                  Select a step in the DAG flowchart above to view step retry history and error telemetry.
                </div>
              ) : selectedStep.error ? (
                <div className="space-y-3">
                  <div className="p-4 bg-red-950/40 border border-red-800/80 rounded-xl space-y-2">
                    <div className="flex items-center gap-2 text-red-300 font-bold text-sm">
                      <XCircle className="w-4 h-4 text-red-400" />
                      Step Execution Failed: [{selectedStep.step_id}]
                    </div>
                    <div className="text-slate-300 font-mono text-[11px] bg-red-950/60 p-2.5 rounded border border-red-900/50 break-all">
                      {typeof selectedStep.error === 'object'
                        ? selectedStep.error.message || JSON.stringify(selectedStep.error, null, 2)
                        : String(selectedStep.error)}
                    </div>
                    <div className="text-[11px] text-red-400 flex items-center gap-2">
                      <span>Total Attempts: <strong className="text-red-200">{selectedStep.attempt}</strong></span>
                      <span>•</span>
                      <span>Execution Latency: <strong className="text-red-200">{selectedStep.latency_ms} ms</strong></span>
                    </div>
                  </div>

                  {Array.from({ length: selectedStep.attempt }).map((_, idx) => {
                    const attemptNum = idx + 1;
                    const isLast = attemptNum === selectedStep.attempt;
                    return (
                      <div
                        key={attemptNum}
                        className={`p-3 rounded-lg border flex justify-between items-center ${
                          isLast
                            ? 'bg-red-950/20 border-red-800/60'
                            : 'bg-slate-950 border-slate-800'
                        }`}
                      >
                        <div>
                          <span className={`font-bold ${isLast ? 'text-red-400' : 'text-amber-400'}`}>
                            Attempt {attemptNum}:
                          </span>{' '}
                          <span className="text-slate-300">
                            {isLast
                              ? 'Max attempts reached. Step execution failed with error.'
                              : `Attempt ${attemptNum} failed. Backing off before retry...`}
                          </span>
                        </div>
                        <div className="text-slate-400 font-mono text-[11px]">
                          Status: {isLast ? 'FAILED' : 'RETRYING'}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : selectedStep.status === 'skipped' ? (
                <div className="p-5 bg-slate-950 border border-slate-800 rounded-xl text-center space-y-1">
                  <div className="font-semibold text-slate-300">Step Skipped</div>
                  <div className="text-slate-500 text-[11px]">
                    Step [{selectedStep.step_id}] was skipped because a prior dependent step failed.
                  </div>
                </div>
              ) : (
                <div className="p-4 bg-emerald-950/30 border border-emerald-800/60 rounded-xl space-y-2">
                  <div className="flex items-center gap-2 text-emerald-400 font-bold">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    Step [{selectedStep.step_id}] Succeeded Cleanly
                  </div>
                  <div className="text-slate-300 text-[11px] space-y-1">
                    <div>
                      Executed in <strong className="text-emerald-300 font-mono">{selectedStep.latency_ms} ms</strong> on attempt {selectedStep.attempt || 1} with zero retries.
                    </div>
                    {selectedStep.completed_at && (
                      <div className="text-slate-500 text-[10px]">
                        Completed at: {new Date(selectedStep.completed_at).toLocaleString('en-US')}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
