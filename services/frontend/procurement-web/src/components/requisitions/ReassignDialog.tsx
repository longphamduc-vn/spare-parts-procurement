import React from 'react';
import { UserCheck } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useProcurement } from '../../context/ProcurementContext';
import { buttonClass } from '../common/Drawer';

const selectClass = 'py-1.5 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold outline-none w-full';

/** Hand the selected requisitions to another LEC reviewer. */
export const ReassignDialog: React.FC<{
  count: number;
  reviewerId: string;
  onReviewer: (employeeId: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
}> = ({ count, reviewerId, onReviewer, onSubmit, onClose }) => {
  const { t } = useLanguage();
  const { lecReviewers } = useProcurement();
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fadeIn" onClick={onClose}>
      <form
        role="dialog"
        aria-modal="true"
        aria-label={t('reviewList.reassign.aria')}
        onSubmit={onSubmit}
        onClick={(e) => e.stopPropagation()}
        className="bg-surface dark:bg-slate-900 rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4 text-xs"
      >
        <h3 className="font-bold text-sm flex items-center gap-2">
          <UserCheck className="w-4 h-4 text-blue-600" /> {t('reviewList.reassign.title', { count })}
        </h3>
        <p className="text-slate-500 dark:text-slate-400">{t('reviewList.reassign.note')}</p>
        <select aria-label={t('reviewList.reassign.reviewer')} value={reviewerId} onChange={(e) => onReviewer(e.target.value)} className={selectClass}>
          {lecReviewers
            .filter((r) => r.isActive)
            .map((r) => (
              <option key={r.id} value={r.employeeId}>
                {r.name} ({r.employeeId}) · {r.assignedProcesses.join(', ')} · {t('reviewList.reassign.limit', { amount: r.approvalLimitUSD.toLocaleString() })}
              </option>
            ))}
        </select>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            {t('common.cancel')}
          </button>
          <button type="submit" disabled={!reviewerId} className={buttonClass.primary}>
            {t('reviewList.reassign.assign')}
          </button>
        </div>
      </form>
    </div>
  );
};
