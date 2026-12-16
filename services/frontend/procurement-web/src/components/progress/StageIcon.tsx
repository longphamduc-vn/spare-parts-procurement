import React from 'react';
import { CheckCircle2, Circle, CircleDot, XCircle } from 'lucide-react';
import type { RequisitionPo } from '../../services/emsPoApi';
import type { Stage } from '../../utils/progress';

/** The PO line of one requisition as procurement-api answered (null: unknown or not readable). */
export interface EmsState {
  loading: boolean;
  data?: RequisitionPo | null;
  /** A poErrorText error. */
  error?: unknown;
}

export const StageIcon: React.FC<{ stage: Stage; size?: string }> = ({ stage, size = 'w-4 h-4' }) => {
  if (stage.state === 'done') return <CheckCircle2 className={`${size} text-emerald-500`} />;
  if (stage.state === 'failed') return <XCircle className={`${size} text-rose-500`} />;
  if (stage.state === 'current') return <CircleDot className={`${size} text-blue-500`} />;
  return <Circle className={`${size} text-slate-300 dark:text-slate-600`} />;
};
