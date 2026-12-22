import React from 'react';
import { Sparkles } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { useProcurement } from '../../../context/ProcurementContext';
import { buttonClass, inputClass, labelClass } from '../../common/Drawer';
import type { QuoteSpec } from '../../../types/requisition';
import type { PurchasePrepItem } from '../../../types/replenishment';
import type { LineIssue, PrepField } from '../../../utils/purchasePrep';
import { SPEC_ORDERS, emNoLocation } from '../../../utils/quoteSpec';
import { FieldIssues, chip } from '../CartLineDetail';
import { useViDescriptionFill } from './useViDescriptionFill';

const errClass = (issues: readonly LineIssue[]) =>
  issues.some((i) => i.level === 'BLOCK') ? ' border-rose-500 dark:border-rose-500 ring-1 ring-rose-400' : '';
const blocked = (issues: readonly LineIssue[]) => issues.some((i) => i.level === 'BLOCK') || undefined;
const muted = 'text-[11px] text-slate-500 dark:text-slate-400';

interface Props {
  idPrefix: string;
  line: PurchasePrepItem;
  onChange: (patch: Partial<PurchasePrepItem>) => void;
  issuesOf: (field: PrepField) => LineIssue[];
}

/** Under the assistant's text: where it came from, or why it is not there. */
const ViNote: React.FC<{ spec: QuoteSpec; busy: boolean; errorKey: string; canAsk: boolean }> = ({ spec, busy, errorKey, canAsk }) => {
  const { t } = useLanguage();
  if (busy) return <p className={muted}>{t('quoteOnly.spec.aiBusy')}</p>;
  if (errorKey) return <p className="text-[11px] text-rose-600 dark:text-rose-300">{t(errorKey)}</p>;
  if (spec.viSource === 'DRAFT') return <p className="text-[11px] text-amber-700 dark:text-amber-300">{t('quoteOnly.spec.aiDraft')}</p>;
  if (spec.viSource === 'FOUND') {
    return (
      <p className={muted}>
        {t('quoteOnly.spec.aiFound')}
        {(spec.viLinks ?? []).map((href, i) => (
          <a key={href} href={href} target="_blank" rel="noreferrer" className="ml-1 font-semibold text-blue-600 hover:underline" title={href}>
            [{i + 1}]
          </a>
        ))}
      </p>
    );
  }
  return canAsk ? null : <p className={muted}>{t('quoteOnly.spec.aiOff')}</p>;
};

/** The Vietnamese name, use, material and specs, filled by the assistant and corrected by hand. */
const ViDescriptionField: React.FC<Props & { set: (patch: QuoteSpec) => void }> = ({ idPrefix, line, onChange, issuesOf, set }) => {
  const { t } = useLanguage();
  const ai = useViDescriptionFill(line, onChange);
  const spec = line.quoteSpec ?? {};
  const issues = issuesOf('viDescription');
  return (
    <div className="col-span-2">
      <div className="flex items-end justify-between gap-2">
        <label className={labelClass} htmlFor={`${idPrefix}-qvi`}>{t('quoteOnly.spec.vi')} *</label>
        <button
          type="button"
          onClick={() => void ai.fill()}
          disabled={!ai.canAsk || ai.busy}
          title={ai.canAsk ? undefined : t('quoteOnly.spec.aiOff')}
          className={`${buttonClass.secondary} mb-1`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          {t('quoteOnly.spec.aiFill')}
        </button>
      </div>
      <textarea
        id={`${idPrefix}-qvi`}
        rows={4}
        aria-invalid={blocked(issues)}
        value={spec.viDescription ?? ''}
        onChange={(e) => set({ viDescription: e.target.value || undefined })}
        placeholder={t('quoteOnly.spec.viPlaceholder')}
        className={`${inputClass}${errClass(issues)}`}
      />
      <ViNote spec={spec} busy={ai.busy} errorKey={ai.errorKey} canAsk={ai.canAsk} />
      <FieldIssues issues={issues} />
    </div>
  );
};

/** A text typed over a value of the EM No: the EM No's value shows under it. */
const EmNoText: React.FC<{ id: string; label: string; value?: string; fromEm?: string; hasEm: boolean; onChange: (v?: string) => void }> = ({
  id,
  label,
  value,
  fromEm,
  hasEm,
  onChange,
}) => {
  const { t } = useLanguage();
  return (
    <div>
      <label className={labelClass} htmlFor={id}>{label}</label>
      <input id={id} value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)} placeholder={fromEm || undefined} className={inputClass} />
      <p className={muted}>{hasEm ? t('quoteOnly.spec.fromEmNo', { value: fromEm || '—' }) : t('quoteOnly.spec.noEmNo')}</p>
    </div>
  );
};

/** Chemical or not, and standard item or special spec. */
const KindFields: React.FC<Props & { set: (patch: QuoteSpec) => void }> = ({ idPrefix, line, issuesOf, set }) => {
  const { t } = useLanguage();
  const spec = line.quoteSpec ?? {};
  const specIssues = issuesOf('specOrder');
  return (
    <>
      <div id={`${idPrefix}-qchem`} tabIndex={-1} className="outline-none">
        <span className={labelClass}>{t('quoteOnly.spec.chemical')} *</span>
        <div role="group" aria-label={t('quoteOnly.spec.chemical')} className="flex gap-1">
          {(['Y', 'N'] as const).map((v) => (
            <button key={v} type="button" aria-pressed={spec.chemical === v} onClick={() => set({ chemical: v })} className={chip(spec.chemical === v)}>
              {t(v === 'Y' ? 'quoteOnly.spec.yes' : 'quoteOnly.spec.no')}
            </button>
          ))}
        </div>
        <FieldIssues issues={issuesOf('chemical')} />
      </div>
      <div>
        <label className={labelClass} htmlFor={`${idPrefix}-qspec`}>{t('quoteOnly.spec.specOrder')} *</label>
        <select
          id={`${idPrefix}-qspec`}
          aria-invalid={blocked(specIssues)}
          value={spec.specOrder ?? ''}
          onChange={(e) => set({ specOrder: (e.target.value || undefined) as QuoteSpec['specOrder'] })}
          className={`${inputClass}${errClass(specIssues)}`}
        >
          <option value="">{t('quoteOnly.choose')}</option>
          {SPEC_ORDERS.map((o) => (
            <option key={o} value={o}>{t(`quoteOnly.spec.specOrderOption.${o}`)}</option>
          ))}
        </select>
        <FieldIssues issues={specIssues} />
      </div>
    </>
  );
};

/** What the purchaser needs to quote the part: the columns of the quote mail. */
export const QuoteSpecFields: React.FC<Props> = (props) => {
  const { idPrefix, line, onChange } = props;
  const { t } = useLanguage();
  const { emNoList } = useProcurement();
  const spec = line.quoteSpec ?? {};
  const set = (patch: QuoteSpec) => onChange({ quoteSpec: { ...spec, ...patch } });
  const em = line.emNo ? emNoList.find((e) => e.emNo === line.emNo) : undefined;
  return (
    <div className="grid grid-cols-2 gap-2">
      <KindFields {...props} set={set} />
      <ViDescriptionField {...props} set={set} />
      <EmNoText
        id={`${idPrefix}-qmaker`}
        label={t('quoteOnly.spec.equipmentMaker')}
        value={spec.equipmentMaker}
        fromEm={em?.maker}
        hasEm={Boolean(em)}
        onChange={(v) => set({ equipmentMaker: v })}
      />
      <EmNoText
        id={`${idPrefix}-qloc`}
        label={t('quoteOnly.spec.location')}
        value={spec.location}
        fromEm={emNoLocation(em)}
        hasEm={Boolean(em)}
        onChange={(v) => set({ location: v })}
      />
      <div className="col-span-2">
        <label className={labelClass} htmlFor={`${idPrefix}-qdrawing`}>{t('quoteOnly.spec.drawingSubmitter')}</label>
        <input
          id={`${idPrefix}-qdrawing`}
          value={spec.drawingSubmitter ?? ''}
          onChange={(e) => set({ drawingSubmitter: e.target.value || undefined })}
          className={inputClass}
        />
      </div>
    </div>
  );
};
