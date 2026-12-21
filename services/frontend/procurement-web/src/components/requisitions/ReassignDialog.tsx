import React from 'react';
import { UserCheck } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useProcurement } from '../../context/ProcurementContext';
import { Modal } from '../common/Modal';
import { buttonClass, inputClass } from '../common/Drawer';

const FORM_ID = 'reassign-dialog-form';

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
  const activeReviewers = lecReviewers.filter((r) => r.isActive);
  const selected = activeReviewers.find((r) => r.employeeId === reviewerId);

  return (
    <Modal
      onClose={onClose}
      width="max-w-md"
      ariaLabel={t('reviewList.reassign.aria')}
      icon={<UserCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />}
      title={t('reviewList.reassign.title', { count })}
      subtitle={t('reviewList.reassign.note')}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            {t('common.cancel')}
          </button>
          <button type="submit" form={FORM_ID} disabled={!reviewerId} className={buttonClass.primary}>
            {t('reviewList.reassign.assign')}
          </button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit} className="space-y-3 text-xs">
        <select
          aria-label={t('reviewList.reassign.reviewer')}
          value={reviewerId}
          onChange={(e) => onReviewer(e.target.value)}
          className={`${inputClass} font-semibold`}
        >
          {activeReviewers.map((r) => (
            <option key={r.id} value={r.employeeId}>
              {r.name} ({r.employeeId})
            </option>
          ))}
        </select>

        {selected && (
          <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 px-3 py-2 space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
            <div>
              <span className="font-semibold text-slate-700 dark:text-slate-200">{t('setup.people.col.processes', 'Processes')}: </span>
              <span>{selected.assignedProcesses.join(', ') || '—'}</span>
            </div>
            <div>
              <span className="font-mono tabular-nums">
                {t('reviewList.reassign.limit', { amount: selected.approvalLimitUSD.toLocaleString() })}
              </span>
            </div>
          </div>
        )}
      </form>
    </Modal>
  );
};
