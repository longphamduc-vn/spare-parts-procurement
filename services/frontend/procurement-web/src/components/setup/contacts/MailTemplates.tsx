import React from 'react';
import { Mail, RotateCcw } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { usePersistentState } from '../../../hooks/usePersistentState';
import { inputClass, labelClass } from '../../common/Drawer';
import { SavedBy } from '../../views/settings/SavedBy';
import { DEFAULT_TEMPLATES, MAIL_VARS, TEMPLATES_KEY, type MailKind, type MailTemplate, unknownMailVars } from '../../../utils/sourcing';

interface CardProps {
  kind: MailKind;
  title: string;
  tpl: MailTemplate;
  canEdit: boolean;
  onChange: (patch: Partial<MailTemplate>) => void;
}

/** A placeholder goes in at the cursor of the body (its end when it has no focus yet). */
const PlaceholderButtons: React.FC<{ kind: MailKind; body: string; onChange: (body: string) => void }> = ({ kind, body, onChange }) => {
  const { t } = useLanguage();
  const insert = (v: string) => {
    const el = document.getElementById(`tpl-${kind}-body`) as HTMLTextAreaElement | null;
    const at = el?.selectionStart ?? body.length;
    onChange(`${body.slice(0, at)}{${v}}${body.slice(el?.selectionEnd ?? at)}`);
  };
  return (
    <div className="flex flex-wrap gap-1" aria-label={t('sourcing.insertPlaceholder')}>
      {MAIL_VARS.map((v) => (
        <button key={v} type="button" onClick={() => insert(v)} className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono text-[10px] hover:bg-indigo-100">
          {`{${v}}`}
        </button>
      ))}
    </div>
  );
};

const TemplateCard: React.FC<CardProps> = ({ kind, title, tpl, canEdit, onChange }) => {
  const { t } = useLanguage();
  const unknown = unknownMailVars(`${tpl.subject} ${tpl.body}`);
  return (
    <div className="p-4 rounded-2xl bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2 text-xs" aria-label={title}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
          <Mail className="w-4 h-4 text-indigo-600" />
          {title} <SavedBy storageKey={TEMPLATES_KEY} />
        </div>
        {canEdit && (
          <button type="button" onClick={() => onChange(DEFAULT_TEMPLATES[kind])} className="flex items-center gap-1 text-slate-500 hover:text-indigo-600 dark:text-slate-400">
            <RotateCcw className="w-3.5 h-3.5" /> {t('sourcing.default')}
          </button>
        )}
      </div>
      <label className={labelClass} htmlFor={`tpl-${kind}-subject`}>{t('sourcing.subject')}</label>
      <input id={`tpl-${kind}-subject`} value={tpl.subject} onChange={(e) => onChange({ subject: e.target.value })} className={inputClass} disabled={!canEdit} />
      <label className={labelClass} htmlFor={`tpl-${kind}-body`}>{t('sourcing.body')}</label>
      <textarea id={`tpl-${kind}-body`} rows={11} value={tpl.body} onChange={(e) => onChange({ body: e.target.value })} className={`${inputClass} font-mono`} disabled={!canEdit} />
      {canEdit && <PlaceholderButtons kind={kind} body={tpl.body} onChange={(body) => onChange({ body })} />}
      {unknown.length > 0 && (
        <p role="alert" className="text-[11px] text-amber-700 dark:text-amber-300">
          {t('sourcing.unknownPlaceholders')}
          {unknown.map((u) => `{${u}}`).join(' ')}
        </p>
      )}
    </div>
  );
};

/** The mails LEC sends to Master Code and Purchaser: subject and body with placeholders, one card each. */
export const MailTemplates: React.FC<{ canEdit: boolean }> = ({ canEdit }) => {
  const { t } = useLanguage();
  const [templates, setTemplates] = usePersistentState<Record<MailKind, MailTemplate>>(TEMPLATES_KEY, DEFAULT_TEMPLATES);
  const setTemplate = (kind: MailKind, patch: Partial<MailTemplate>) =>
    setTemplates((all) => ({ ...DEFAULT_TEMPLATES, ...all, [kind]: { ...(all[kind] ?? DEFAULT_TEMPLATES[kind]), ...patch } }));
  const mails: { kind: MailKind; title: string }[] = [
    { kind: 'ACTIVE_CODE', title: t('sourcing.mailActiveCode') },
    { kind: 'ASSIGN', title: t('sourcing.mailAssign') },
    { kind: 'QUOTE', title: t('sourcing.mailQuote') },
  ];
  return (
    <>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {mails.map(({ kind, title }) => (
          <TemplateCard key={kind} kind={kind} title={title} tpl={templates[kind] ?? DEFAULT_TEMPLATES[kind]} canEdit={canEdit} onChange={(patch) => setTemplate(kind, patch)} />
        ))}
      </div>
      <p className="text-[11px] text-slate-500 dark:text-slate-400">
        {t('sourcing.placeholders')}
        {MAIL_VARS.map((v) => `{${v}}`).join(' ')}
        {t('sourcing.placeholdersNote')}
      </p>
    </>
  );
};
