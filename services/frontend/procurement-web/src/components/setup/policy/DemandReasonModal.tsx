import React from 'react';
import { Tag } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { DemandReasonConfig, Priority } from '../../../types';
import { Modal } from '../../common/Modal';
import { buttonClass, inputClass, labelClass } from '../../common/Drawer';

interface DemandReasonModalProps {
  isOpen: boolean;
  /** Editing an existing reason: the code is its key and stays as it is. */
  isEditing?: boolean;
  /** Why the form cannot be saved (e.g. the code is taken). */
  error?: string | null;
  newReason: DemandReasonConfig;
  setNewReason: React.Dispatch<React.SetStateAction<DemandReasonConfig>>;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

const FORM_ID = 'demand-reason-form';

export const DemandReasonModal: React.FC<DemandReasonModalProps> = ({
  isOpen,
  isEditing = false,
  error,
  newReason,
  setNewReason,
  onClose,
  onSubmit,
}) => {
  const { t } = useLanguage();
  if (!isOpen) return null;

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      width="max-w-lg"
      closeOnBackdrop={false}
      icon={<Tag className="w-4 h-4 text-blue-600 dark:text-blue-400" />}
      title={isEditing ? t('reasons.editTitle', { code: newReason.code }) : t('reasons.addTitle')}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            {t('common.cancel')}
          </button>
          <button type="submit" form={FORM_ID} className={buttonClass.primary}>
            {isEditing ? t('common.save') : t('reasons.add')}
          </button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit} className="space-y-3.5 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={labelClass}>{t('reasons.code')} *</label>
            <input
              type="text"
              required
              placeholder={t('reasons.codePlaceholder')}
              aria-label={t('reasons.code')}
              disabled={isEditing}
              title={isEditing ? t('reasons.codeLocked') : undefined}
              value={newReason.code}
              onChange={(e) => setNewReason({ ...newReason, code: e.target.value.toUpperCase() })}
              className={`${inputClass} font-mono font-bold uppercase`}
            />
          </div>

          <div>
            <label className={labelClass}>{t('reasons.priority')}</label>
            <select
              aria-label={t('reasons.priority')}
              value={newReason.priority}
              onChange={(e) => setNewReason({ ...newReason, priority: e.target.value as Priority })}
              className={`${inputClass} font-semibold`}
            >
              <option value="URGENT">{t('reasons.priorityUrgent')}</option>
              <option value="HIGH">{t('reasons.priorityHigh')}</option>
              <option value="MEDIUM">{t('reasons.priorityMedium')}</option>
              <option value="LOW">{t('reasons.priorityLow')}</option>
            </select>
          </div>
        </div>

        <div>
          <label className={labelClass}>{t('reasons.label')} *</label>
          <input
            type="text"
            required
            placeholder={t('reasons.labelPlaceholder')}
            aria-label={t('reasons.label')}
            value={newReason.label}
            onChange={(e) => setNewReason({ ...newReason, label: e.target.value })}
            className={`${inputClass} font-semibold`}
          />
        </div>

        <div>
          <label className={labelClass}>{t('reasons.impact')}</label>
          <input
            type="text"
            placeholder={t('reasons.impactPlaceholder')}
            aria-label={t('reasons.impact')}
            value={newReason.impactDescription}
            onChange={(e) => setNewReason({ ...newReason, impactDescription: e.target.value })}
            className={inputClass}
          />
        </div>

        {error && (
          <p role="alert" className="text-rose-600 dark:text-rose-400 font-semibold">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
};
