import React from 'react';
import { useLanguage } from '../../context/LanguageContext';
import { inputClass, labelClass } from '../common/Drawer';
import { CORRECTABLE_FIELDS, type CorrectableField, type EmsPoLine } from '../../services/emsPoApi';
import { FIELD_LABEL } from './poLines';

/**
 * The fields EMS often has wrong. Each shows the EMS value under it; an empty field gives the EMS
 * value back. "EMS changed" means EMS has a new value since the correction: check it.
 */
export const CorrectionFields: React.FC<{
  line: EmsPoLine;
  draft: Record<CorrectableField, string>;
  onChange: (field: CorrectableField, value: string) => void;
  disabled: boolean;
}> = ({ line, draft, onChange, disabled }) => {
  const { t } = useLanguage();
  return (
    <section className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
      <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">{t('poTracking.corrections', 'Corrections (Admin)')}</h3>
      <p className="text-[11px] text-slate-500 dark:text-slate-400">
        {t('poTracking.correctionsHint', 'EMS is not changed: the app uses these values. Empty a field to use the EMS value again.')}
      </p>
      <div className="grid grid-cols-2 gap-3">
        {CORRECTABLE_FIELDS.map((field) => (
          <div key={field}>
            <label htmlFor={`po-fix-${field}`} className={labelClass}>{t(`poTracking.field.${field}`, FIELD_LABEL[field])}</label>
            <input id={`po-fix-${field}`} value={draft[field]} disabled={disabled} onChange={(e) => onChange(field, e.target.value)}
              className={inputClass} />
            <span className="mt-0.5 block truncate text-[10px] text-slate-500 dark:text-slate-400" title={line.ems_values[field]}>
              {line.corrected.includes(field)
                ? t('poTracking.emsWas', 'EMS: {{value}}', { value: line.ems_values[field] || '—' })
                : t('poTracking.fromEms', 'From EMS')}
              {line.ems_changed.includes(field) && (
                <span className="ml-1 font-semibold text-amber-700 dark:text-amber-300">{t('poTracking.emsChanged', 'EMS changed')}</span>
              )}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
};
