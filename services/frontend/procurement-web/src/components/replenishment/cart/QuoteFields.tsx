import React from 'react';
import { useLanguage } from '../../../context/LanguageContext';
import { inputClass, labelClass } from '../../common/Drawer';
import type { QuotePurpose, RequisitionPurpose } from '../../../types/requisition';
import type { PurchasePrepItem } from '../../../types/replenishment';
import type { LineIssue, PrepField } from '../../../utils/purchasePrep';
import { QUOTE_PURPOSES } from '../../../utils/requisitionPurpose';
import { FieldIssues, chip } from '../CartLineDetail';

const KINDS: readonly RequisitionPurpose[] = ['PURCHASE', 'QUOTE_ONLY'];

/** Buy the part, or only ask for its price: the line's fields and checks follow the choice. */
export const LineKindSwitch: React.FC<{ value: RequisitionPurpose | undefined; onChange: (purpose: RequisitionPurpose) => void }> = ({ value, onChange }) => {
  const { t } = useLanguage();
  const current = value ?? 'PURCHASE';
  return (
    <div role="group" aria-label={t('quoteOnly.kind')} className="flex items-center gap-1">
      {KINDS.map((k) => (
        <button key={k} type="button" aria-pressed={current === k} onClick={() => onChange(k)} className={chip(current === k)}>
          {t(k === 'PURCHASE' ? 'quoteOnly.kindPurchase' : 'quoteOnly.kindQuote')}
        </button>
      ))}
    </div>
  );
};

const errClass = (issues: readonly LineIssue[]) =>
  issues.some((i) => i.level === 'BLOCK') ? ' border-rose-500 dark:border-rose-500 ring-1 ring-rose-400' : '';

/** In place of "Reason & schedule" on a quote line: why the price is asked for and by when. */
export const QuoteRequestFields: React.FC<{
  idPrefix: string;
  line: PurchasePrepItem;
  onChange: (patch: Partial<PurchasePrepItem>) => void;
  issuesOf: (field: PrepField) => LineIssue[];
}> = ({ idPrefix, line, onChange, issuesOf }) => {
  const { t } = useLanguage();
  const purposeIssues = issuesOf('quotePurpose');
  const dueIssues = issuesOf('quoteDueDate');
  return (
    <div className="space-y-2">
      <p className="text-slate-500 dark:text-slate-400">{t('quoteOnly.hint')}</p>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className={labelClass} htmlFor={`${idPrefix}-qpurpose`}>{t('quoteOnly.purposeLabel')} *</label>
          <select
            id={`${idPrefix}-qpurpose`}
            aria-invalid={purposeIssues.some((i) => i.level === 'BLOCK') || undefined}
            value={line.quotePurpose ?? ''}
            onChange={(e) => onChange({ quotePurpose: (e.target.value || undefined) as QuotePurpose | undefined })}
            className={`${inputClass}${errClass(purposeIssues)}`}
          >
            <option value="">{t('quoteOnly.choose')}</option>
            {QUOTE_PURPOSES.map((p) => (
              <option key={p} value={p}>{t(`quoteOnly.purpose.${p}`)}</option>
            ))}
          </select>
          <FieldIssues issues={purposeIssues} />
        </div>
        <div>
          <label className={labelClass} htmlFor={`${idPrefix}-qdue`}>{t('quoteOnly.dueDate')} *</label>
          <input
            id={`${idPrefix}-qdue`}
            type="date"
            aria-invalid={dueIssues.some((i) => i.level === 'BLOCK') || undefined}
            value={line.quoteDueDate ?? ''}
            onChange={(e) => onChange({ quoteDueDate: e.target.value || undefined })}
            className={`${inputClass}${errClass(dueIssues)}`}
          />
          <FieldIssues issues={dueIssues} />
        </div>
      </div>
    </div>
  );
};
