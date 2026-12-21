import React from 'react';
import { useLanguage } from '../../context/LanguageContext';
import { inputClass, labelClass } from '../common/Drawer';
import type { PurchasePrepItem } from '../../types/replenishment';
import type { LineIssue, PrepField } from '../../utils/purchasePrep';
import { PURCHASE_REASONS, PURCHASE_REASON_GROUPS, WHY_NEW_OPTIONS, purchaseReasonOf } from '../../utils/purchaseReasons';
import { FieldIssues, chip } from './CartLineDetail';

interface Props {
  idPrefix: string;
  line: PurchasePrepItem;
  onChange: (patch: Partial<PurchasePrepItem>) => void;
  issuesOf: (field: PrepField) => LineIssue[];
}

/** The reasons by group, as options of a select (the empty choice is the caller's). */
export const PurchaseReasonOptions: React.FC = () => {
  const { t } = useLanguage();
  return (
    <>
      {PURCHASE_REASON_GROUPS.map((g) => (
        <optgroup key={g} label={t(`purchaseReason.group.${g}`)}>
          {PURCHASE_REASONS.filter((r) => r.group === g).map((r) => (
            <option key={r.code} value={r.code}>{t(`purchaseReason.reasons.${r.code}.label`)}</option>
          ))}
        </optgroup>
      ))}
    </>
  );
};

const errClass = (issues: readonly LineIssue[]) =>
  issues.some((i) => i.level === 'BLOCK') ? ' border-rose-500 dark:border-rose-500 ring-1 ring-rose-400' : '';

/** Purchase reason and its guide: when to use it, the quantity basis, an example and who confirms. */
export const PurchaseReasonPicker: React.FC<Props> = ({ idPrefix, line, onChange, issuesOf }) => {
  const { t } = useLanguage();
  const reason = purchaseReasonOf(line.purchaseReason);
  const text = (key: string) => t(`purchaseReason.reasons.${line.purchaseReason}.${key}`);
  const issues = issuesOf('purchaseReason');
  return (
    <div className="space-y-1">
      <label className={labelClass} htmlFor={`${idPrefix}-preason`}>{t('purchaseReason.field.reason')} *</label>
      <select
        id={`${idPrefix}-preason`}
        aria-invalid={errClass(issues) ? true : undefined}
        value={line.purchaseReason ?? ''}
        onChange={(e) => {
          const next = purchaseReasonOf(e.target.value);
          onChange({ purchaseReason: e.target.value || undefined, ...(next ? { priority: next.priority } : {}) });
        }}
        className={`${inputClass}${errClass(issues)}`}
      >
        <option value="">{t('purchaseReason.field.choose')}</option>
        <PurchaseReasonOptions />
      </select>
      <FieldIssues issues={issues} />
      {reason && (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 rounded-lg bg-slate-100 dark:bg-slate-800/60 p-2 text-[11px]">
          <dt className="text-slate-500 dark:text-slate-400">{t('purchaseReason.field.when')}</dt>
          <dd>{text('when')}</dd>
          <dt className="text-slate-500 dark:text-slate-400">{t('purchaseReason.field.qtyBasis')}</dt>
          <dd>{text('qty')}</dd>
          <dt className="text-slate-500 dark:text-slate-400">{t('purchaseReason.field.example')}</dt>
          <dd className="italic">{text('example')}</dd>
          <dt className="text-slate-500 dark:text-slate-400">{t('purchaseReason.field.confirmer')}</dt>
          <dd>{text('confirmer')}</dd>
        </dl>
      )}
    </div>
  );
};

/** Why the part is bought new, and the reference the purchase rests on. */
export const WhyNewAndReference: React.FC<Props> = ({ idPrefix, line, onChange, issuesOf }) => {
  const { t } = useLanguage();
  const chosen = line.whyNew ?? [];
  const toggle = (code: string) => {
    const next = chosen.includes(code) ? chosen.filter((c) => c !== code) : [...chosen, code];
    onChange({ whyNew: next.length ? next : undefined });
  };
  const ref = line.purchaseReason ? t(`purchaseReason.reasons.${line.purchaseReason}.ref`) : '';
  return (
    <>
      <div>
        <span className={labelClass}>{t('purchaseReason.field.whyNew')}</span>
        <div id={`${idPrefix}-whynew`} tabIndex={-1} className="flex flex-wrap gap-1">
          {WHY_NEW_OPTIONS.map((code) => (
            <button key={code} type="button" aria-pressed={chosen.includes(code)} onClick={() => toggle(code)} className={chip(chosen.includes(code))}>
              {t(`purchaseReason.whyNew.${code}`)}
            </button>
          ))}
        </div>
        <input
          aria-label={t('purchaseReason.field.whyNewNote')}
          placeholder={t('purchaseReason.field.whyNewNote')}
          value={line.whyNewNote ?? ''}
          onChange={(e) => onChange({ whyNewNote: e.target.value || undefined })}
          className={`${inputClass} mt-1`}
        />
        <FieldIssues issues={issuesOf('whyNew')} />
      </div>
      <div>
        <label className={labelClass} htmlFor={`${idPrefix}-ref`}>{t('purchaseReason.field.reference')}</label>
        <input
          id={`${idPrefix}-ref`}
          value={line.referenceNo ?? ''}
          onChange={(e) => onChange({ referenceNo: e.target.value || undefined })}
          placeholder={ref && ref !== '—' ? ref : t('purchaseReason.field.referencePlaceholder')}
          className={`${inputClass} font-mono`}
        />
        <FieldIssues issues={issuesOf('reference')} />
      </div>
    </>
  );
};
