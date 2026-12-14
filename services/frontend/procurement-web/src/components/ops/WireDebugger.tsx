import React, { useMemo } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import type { StepRunRecord } from '../../types/ops';
import { parseWireData } from './wireParse';
import { InternalStepCard, RequestColumn, ResponseColumn } from './WireColumns';
import { errorBox } from './styles';

/** The network call of one step (request and response), read from the run's log. */
export const WireDebugger: React.FC<{ stepId: string; step?: StepRunRecord; logs: string; isFailed: boolean }> = ({
  stepId, step, logs, isFailed,
}) => {
  const { t } = useLanguage();
  const wire = useMemo(() => parseWireData({ stepId, step, logs, isFailed }), [stepId, step, logs, isFailed]);
  if (!wire.hasWireCall && wire.stepType !== 'call') return <InternalStepCard stepId={stepId} step={step} wire={wire} />;

  const failed = isFailed || /^[45]/.test(wire.status ?? '') || Boolean(wire.errorDetail);
  return (
    <div className="space-y-4">
      {failed && wire.errorDetail && (
        <div className={`${errorBox} flex items-start gap-2`}>
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold">{t('ops.wire.error', { step: stepId })}</div>
            <div className="mt-1 font-mono text-[11px] break-all">{wire.errorDetail}</div>
          </div>
        </div>
      )}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <RequestColumn stepId={stepId} wire={wire} />
        <ResponseColumn wire={wire} failed={failed} />
      </div>
    </div>
  );
};
