import React, { useMemo } from 'react';
import { AlertTriangle } from 'lucide-react';
import { StepRunRecord } from '../../types';
import { parseWireData } from './wireParse';
import { InternalStepCard, RequestColumn, ResponseColumn } from './WireColumns';

interface WireDebuggerProps {
  stepId: string;
  step?: StepRunRecord;
  logs?: string;
  isFailed?: boolean;
}

export const WireDebugger: React.FC<WireDebuggerProps> = ({
  stepId,
  step,
  logs = '',
  isFailed = false,
}) => {
  // Parse wire telemetry dynamically from real execution logs for this step
  const wireData = useMemo(() => parseWireData({ stepId, step, logs, isFailed }), [stepId, step, logs, isFailed]);

  // 1. If step is an internal engine processing step (transform, join, db_upsert, notify)
  if (!wireData.hasWireCall && wireData.stepType !== 'call') {
    return <InternalStepCard stepId={stepId} step={step} wireData={wireData} />;
  }

  // 2. If it is a wire call, render full telemetry
  const isCallFailed = isFailed || wireData.status?.startsWith('4') || wireData.status?.startsWith('5') || Boolean(wireData.errorDetail);

  return (
    <div className="space-y-4">
      {/* Diagnostics Alert Banner (if error occurred) */}
      {isCallFailed && wireData.errorDetail && (
        <div className="bg-red-950/40 border border-red-800/60 rounded-xl p-3.5 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-red-400 flex-shrink-0 mt-0.5" />
          <div className="text-xs">
            <span className="font-bold text-red-300">
              Execution Error on Step [{stepId}]:
            </span>
            <p className="text-red-200/90 mt-1 font-mono break-all text-[11px] bg-red-950/80 p-2 rounded border border-red-900/50">
              {wireData.errorDetail}
            </p>
          </div>
        </div>
      )}

      {/* Wire Request & Response Split Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <RequestColumn stepId={stepId} wireData={wireData} />
        <ResponseColumn wireData={wireData} isCallFailed={isCallFailed} />
      </div>
    </div>
  );
};
