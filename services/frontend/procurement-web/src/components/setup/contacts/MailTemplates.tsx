import React, { useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { usePersistentState } from '../../../hooks/usePersistentState';
import { inputClass, labelClass } from '../../common/Drawer';
import { Tabs } from '../../common/Tabs';
import { useConfirm } from '../../common/Confirm';
import { SavedBy } from '../../views/settings/SavedBy';
import { RichTextEditor } from '../../common/RichTextEditor';
import { textToHtml } from '../../../utils/mailHtml';
import { DEFAULT_TEMPLATES, TEMPLATES_KEY, listMail, type MailKind, type MailTemplate, unknownMailVars } from '../../../utils/sourcing';
import { MAIL_KINDS, MAIN_VARS, ONE_CODE_VARS, SAMPLE_CONTACT, SAMPLE_GROUPS } from './mailSample';
import { MailPreview } from './MailPreview';
import { useMailSignature } from './useMailSignature';

const chip = 'px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono text-[10px] hover:bg-indigo-100';

/** The placeholders to put in: the ones for every mail, the one-code ones behind "More". */
export function usePlaceholders() {
  const [more, setMore] = useState(false);
  const vars = [...MAIN_VARS, ...(more ? ONE_CODE_VARS : [])].map((v) => `{${v}}`);
  return { vars, more, toggle: () => setMore((m) => !m) };
}

/** The subject line with its own placeholder buttons, put in at the cursor. */
const SubjectInput: React.FC<{ id: string; value: string; vars: string[]; canEdit: boolean; onChange: (v: string) => void }> = ({ id, value, vars, canEdit, onChange }) => {
  const ref = useRef<HTMLInputElement>(null);
  const insert = (v: string) => {
    const at = ref.current?.selectionStart ?? value.length;
    onChange(`${value.slice(0, at)}${v}${value.slice(ref.current?.selectionEnd ?? at)}`);
  };
  return (
    <>
      <input ref={ref} id={id} value={value} onChange={(e) => onChange(e.target.value)} className={inputClass} disabled={!canEdit} />
      {canEdit && (
        <div className="flex flex-wrap gap-1">
          {vars.filter((v) => v !== '{items}').map((v) => (
            <button key={v} type="button" aria-label={`Subject ${v}`} onClick={() => insert(v)} className={chip}>
              {v}
            </button>
          ))}
        </div>
      )}
    </>
  );
};

interface EditorProps {
  kind: MailKind;
  title: string;
  tpl: MailTemplate;
  canEdit: boolean;
  onChange: (patch: Partial<MailTemplate>) => void;
}

const TemplateEditor: React.FC<EditorProps> = ({ kind, title, tpl, canEdit, onChange }) => {
  const { t } = useLanguage();
  const confirm = useConfirm();
  const p = usePlaceholders();
  const unknown = unknownMailVars(`${tpl.subject} ${tpl.body}`);
  const reset = async () => {
    if (await confirm({ title: t('sourcing.setup.resetTitle'), message: t('sourcing.setup.resetMessage', { name: title }) })) onChange(DEFAULT_TEMPLATES[kind]);
  };
  return (
    <div className="space-y-2" aria-label={title}>
      <div className="flex items-center justify-between">
        <SavedBy storageKey={TEMPLATES_KEY} />
        {canEdit && (
          <button type="button" onClick={reset} className="flex items-center gap-1 text-slate-500 hover:text-blue-600 dark:text-slate-400">
            <RotateCcw className="w-3.5 h-3.5" /> {t('sourcing.default')}
          </button>
        )}
      </div>
      <label className={labelClass} htmlFor={`tpl-${kind}-subject`}>{t('sourcing.subject')}</label>
      <SubjectInput id={`tpl-${kind}-subject`} value={tpl.subject} vars={p.vars} canEdit={canEdit} onChange={(subject) => onChange({ subject })} />
      <div className={labelClass}>{t('sourcing.body')}</div>
      <RichTextEditor id={`tpl-${kind}-body`} label={`${title} ${t('sourcing.body')}`} value={textToHtml(tpl.body)} onChange={(body) => onChange({ body })} disabled={!canEdit} inserts={p.vars} insertsLabel={t('sourcing.insertPlaceholder')} />
      {canEdit && (
        <button type="button" onClick={p.toggle} aria-expanded={p.more} className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline">
          {t(p.more ? 'sourcing.setup.lessVars' : 'sourcing.setup.moreVars')}
        </button>
      )}
      {unknown.length > 0 && (
        <p role="alert" className="text-[11px] text-amber-700 dark:text-amber-300">
          {t('sourcing.unknownPlaceholders')}
          {unknown.map((u) => `{${u}}`).join(' ')}
        </p>
      )}
    </div>
  );
};

/** Saved templates (server setting), each falling back to its default. */
export function useMailTemplates() {
  const [templates, setTemplates] = usePersistentState<Record<MailKind, MailTemplate>>(TEMPLATES_KEY, DEFAULT_TEMPLATES);
  const get = (kind: MailKind) => templates[kind] ?? DEFAULT_TEMPLATES[kind];
  const set = (kind: MailKind, patch: Partial<MailTemplate>) =>
    setTemplates((all) => ({ ...DEFAULT_TEMPLATES, ...all, [kind]: { ...(all[kind] ?? DEFAULT_TEMPLATES[kind]), ...patch } }));
  return { get, set };
}

/** One template at a time: the editor on the left, the whole mail with sample codes on the right. */
export const MailTemplates: React.FC<{ canEdit: boolean }> = ({ canEdit }) => {
  const { t } = useLanguage();
  const templates = useMailTemplates();
  const signature = useMailSignature();
  const [kind, setKind] = useState<MailKind>('ACTIVE_CODE');
  const tpl = templates.get(kind);
  const title = t(MAIL_KINDS.find((m) => m.kind === kind)?.title ?? '');
  return (
    <div className="space-y-3 text-xs">
      <Tabs variant="segmented" ariaLabel={t('sourcing.setup.templatesTab')} tabs={MAIL_KINDS.map((m) => ({ id: m.kind, label: t(m.title) }))} active={kind} onChange={setKind} />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <TemplateEditor key={kind} kind={kind} title={title} tpl={tpl} canEdit={canEdit} onChange={(patch) => templates.set(kind, patch)} />
        <MailPreview mail={listMail(tpl, SAMPLE_GROUPS, SAMPLE_CONTACT, signature.person.name, signature.html)} />
      </div>
    </div>
  );
};
