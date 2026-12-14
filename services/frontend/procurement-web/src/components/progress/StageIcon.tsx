import React from 'react';
import { CheckCircle2, Circle, CircleDot, XCircle } from 'lucide-react';
import type { EmsPoProgress, Stage } from '../../utils/progress';

/** EMS PO progress of one requisition, as read on demand. */
export interface EmsState {
  loading: boolean;
  data?: EmsPoProgress | null;
  error?: string;
}

export const StageIcon: React.FC<{ stage: Stage; size?: string }> = ({ stage, size = 'w-4 h-4' }) => {
  if (stage.state === 'done') return <CheckCircle2 className={`${size} text-emerald-500`} />;
  if (stage.state === 'failed') return <XCircle className={`${size} text-rose-500`} />;
  if (stage.state === 'current') return <CircleDot className={`${size} text-blue-500`} />;
  return <Circle className={`${size} text-slate-300 dark:text-slate-600`} />;
};
