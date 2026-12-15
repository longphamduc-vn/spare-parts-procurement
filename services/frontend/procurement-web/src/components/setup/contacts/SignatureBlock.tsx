import React from 'react';
import { PenLine } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { inputClass, labelClass } from '../../common/Drawer';
import { SavedBy } from '../../views/settings/SavedBy';
import { mailDocument, type CompanySignature, type PersonSignature } from '../../../utils/mailHtml';
import { SIGNATURE_KEY, useMailSignature } from './useMailSignature';

const PERSON: { field: keyof PersonSignature; label: string }[] = [
  { field: 'name', label: 'sourcing.setup.sigName' },
  { field: 'team', label: 'sourcing.setup.sigTeam' },
  { field: 'phone', label: 'sourcing.setup.sigPhone' },
  { field: 'email', label: 'sourcing.setup.sigEmail' },
];

/**
 * The signature under every mail LEC sends: their own part (People unless typed over) and the
 * company part, which only users who may edit the mail settings change. A preview shows the result.
 */
export const SignatureBlock: React.FC<{ canEdit: boolean }> = ({ canEdit }) => {
  const { t } = useLanguage();
  const sig = useMailSignature();
  const field = (id: string, label: string, input: React.ReactNode, tag?: string) => (
    <label key={id} className="block space-y-0.5">
      <span className={labelClass}>
        {label}
        {tag && <span className="ml-1.5 px-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[10px] font-normal normal-case text-slate-500 dark:text-slate-400">{tag}</span>}
      </span>
      {input}
    </label>
  );
  const companyField = (f: keyof CompanySignature, label: string, rows = 1) =>
    field(`sig-${f}`, t(label), rows > 1 ? (
      <textarea rows={rows} value={sig.company[f]} onChange={(e) => sig.setCompany(f, e.target.value)} disabled={!canEdit} className={inputClass} />
    ) : (
      <input value={sig.company[f]} onChange={(e) => sig.setCompany(f, e.target.value)} disabled={!canEdit} className={inputClass} />
    ));
  return (
    <section className="p-4 rounded-2xl bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3 text-xs" aria-label={t('sourcing.setup.signature')}>
      <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
        <PenLine className="w-4 h-4 text-indigo-600" /> {t('sourcing.setup.signature')} <SavedBy storageKey={SIGNATURE_KEY} />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-2">
          <div className="font-semibold">{t('sourcing.setup.signatureMine')}</div>
          {PERSON.map(({ field: f, label }) =>
            field(
              `sig-${f}`,
              t(label),
              <input value={sig.person[f] === sig.fromPeople[f] ? '' : sig.person[f]} placeholder={sig.fromPeople[f]} onChange={(e) => sig.setPerson(f, e.target.value)} className={inputClass} />,
              sig.person[f] === sig.fromPeople[f] && sig.fromPeople[f] ? t('sourcing.setup.fromPeople') : undefined,
            ),
          )}
        </div>
        <div className="space-y-2">
          <div className="font-semibold">{t('sourcing.setup.signatureCompany')}</div>
          {companyField('company', 'sourcing.setup.sigCompany')}
          {companyField('address', 'sourcing.setup.sigAddress', 2)}
          {companyField('notice', 'sourcing.setup.sigNotice', 4)}
        </div>
      </div>
      <div className={labelClass}>{t('sourcing.setup.signaturePreview')}</div>
      {/* mailDocument cleans the HTML (DOMPurify) before it is shown. */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white text-black dark:bg-slate-100 dark:text-black p-3" data-testid="signature-preview" dangerouslySetInnerHTML={{ __html: mailDocument('<p>Dear <b>…,</b></p><p></p><p>Thanks and best regards,</p>', sig.html) }} />
    </section>
  );
};
