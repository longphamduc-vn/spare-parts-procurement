import React, { useCallback, useMemo } from 'react';
import { Mail, RotateCcw } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { usePersistentState } from '../../../hooks/usePersistentState';
import { useToast } from '../../common/Toast';
import { inputClass, labelClass } from '../../common/Drawer';
import { DataGrid } from '../../grid/DataGrid';
import { MailTestBlock } from './MailTestBlock';
import type { GridChanges, GridColumn, GridSaveError } from '../../grid/types';
import { usePermissions } from '../../../hooks/usePermissions';
import {
  CONTACTS_KEY,
  DEFAULT_TEMPLATES,
  DEFAULT_CONTACTS,
  EMPTY_CONTACTS,
  MAIL_VARS,
  TEMPLATES_KEY,
  type ContactRole,
  type MailKind,
  type MailTemplate,
  type SourcingContact,
  type SourcingContacts,
  unknownMailVars,
} from '../../../utils/sourcing';
import { useProcurement } from '../../../context/ProcurementContext';
import { SavedBy } from './SavedBy';
import { useAuth } from '../../../context/AuthContext';
import { personnelApi } from '../../../services/procurementApi';

const split = (v: unknown) =>
  String(v ?? '')
    .split(/[;,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);

/**
 * Settings > Purchase policy > Master Code & Purchaser: who LEC asks to activate a Stop PO code
 * again (Master Code) and to quote a code without a price (Purchaser), and the mails sent to them.
 */
export const SourcingTab: React.FC = () => {
  const { t } = useLanguage();
  const notify = useToast();
  const canEdit = usePermissions().editSourcing;
  // A contact is a person of Settings > People: the employee number fills the name and e-mail.
  const { personnelList } = useProcurement();
  const personByNo = useMemo(() => new Map(personnelList.map((p) => [p.employeeId.toUpperCase(), p])), [personnelList]);
  const [contacts, setContacts] = usePersistentState<SourcingContacts>(CONTACTS_KEY, DEFAULT_CONTACTS);
  const { session, getToken } = useAuth();

  // The EMS personId of each saved contact: EMS names the buyer of a code by it (names repeat).
  const emsPerson = useCallback(
    async (no: string) => {
      const token = session ? getToken() : null;
      if (!token) return undefined;
      try {
        const { employees } = await personnelApi.emsSearch(token, { employee_no: no });
        return employees.find((e) => e.employee_no.toUpperCase() === no);
      } catch {
        return undefined;
      }
    },
    [session, getToken],
  );
  const [templates, setTemplates] = usePersistentState<Record<MailKind, MailTemplate>>(TEMPLATES_KEY, DEFAULT_TEMPLATES);

  const columns = useMemo<GridColumn<SourcingContact>[]>(
    () => [
      { key: 'employeeId', title: t('sourcing.employeeId'), type: 'text', required: true, upper: true, width: 110, get: (c) => c.employeeId },
      { key: 'name', title: t('sourcing.name'), type: 'text', width: 170, get: (c) => c.name },
      {
        key: 'email',
        title: t('sourcing.email'),
        type: 'text',
        width: 210,
        get: (c) => c.email,
        validate: (v) => (split(v).every((e) => /^[^@\s]+@[^@\s]+$/.test(e)) ? null : t('sourcing.badEmail')),
      },
      { key: 'cc', title: 'CC', type: 'text', width: 200, get: (c) => c.cc ?? '' },
      { key: 'scope', title: t('sourcing.scope'), type: 'text', width: 240, get: (c) => c.scope.join('; ') },
      { key: 'active', title: t('sourcing.active'), type: 'checkbox', width: 80, get: (c) => c.active },
      { key: 'emsPersonId', title: t('sourcing.emsId'), type: 'text', width: 110, readOnly: true, get: (c) => c.emsPersonId ?? '' },
    ],
    [t],
  );

  const saver = useCallback(
    (role: ContactRole) =>
      async ({ upserts, deletes }: GridChanges): Promise<GridSaveError[]> => {
        // Blank name / e-mail come from the person with that employee number.
        // The EMS directory gives the personId (and name / e-mail when People has none).
        const problems: GridSaveError[] = [];
        const noEmsId: string[] = [];
        for (const u of upserts) {
          const no = String(u.draft.employeeId ?? '').trim().toUpperCase();
          const person = personByNo.get(no);
          const ems = await emsPerson(no);
          u.draft.emsPersonId = ems?.ems_person_id ?? '';
          if (!ems) noEmsId.push(no);
          if (!String(u.draft.name ?? '').trim()) u.draft.name = person?.name ?? ems?.name ?? '';
          if (!split(u.draft.email).length) u.draft.email = person?.email ?? ems?.email ?? '';
          if (!String(u.draft.name).trim())
            problems.push({ key: u.key, field: 'name', message: t('sourcing.notInPeople', { no }) });
          if (!split(u.draft.email).length)
            problems.push({ key: u.key, field: 'email', message: t('sourcing.emailNeeded') });
        }
        if (problems.length) return problems;
        setContacts((all) => {
          const gone = new Set([...deletes, ...upserts.filter((u) => !u.isNew).map((u) => u.key)]);
          const kept = (all[role] ?? []).filter((c) => !gone.has(c.employeeId));
          const changed = upserts.map(({ draft }) => ({
            employeeId: String(draft.employeeId).trim().toUpperCase(),
            name: String(draft.name).trim(),
            email: split(draft.email).join(';'),
            cc: split(draft.cc).join(';') || undefined,
            scope: split(draft.scope),
            active: Boolean(draft.active),
            emsPersonId: String(draft.emsPersonId ?? '') || undefined,
          }));
          return { ...EMPTY_CONTACTS, ...all, [role]: [...kept, ...changed] };
        });
        notify(t('sourcing.saved', { changed: upserts.length, deleted: deletes.length }));
        if (noEmsId.length)
          notify(
            t('sourcing.noEmsId', { people: noEmsId.join(', ') }),
            { tone: 'warning' },
          );
        return [];
      },
    [setContacts, notify, t, personByNo, emsPerson],
  );

  const setTemplate = (kind: MailKind, patch: Partial<MailTemplate>) => setTemplates((all) => ({ ...DEFAULT_TEMPLATES, ...all, [kind]: { ...(all[kind] ?? DEFAULT_TEMPLATES[kind]), ...patch } }));

  const roles: { role: ContactRole; title: string; hint: string }[] = [
    {
      role: 'MASTER_CODE',
      title: 'Master Code',
      hint: t('sourcing.activeCodeHint'),
    },
    {
      role: 'PURCHASER',
      title: 'Purchaser',
      hint: t('sourcing.quoteHint'),
    },
  ];
  const mails: { kind: MailKind; title: string }[] = [
    { kind: 'ACTIVE_CODE', title: t('sourcing.mailActiveCode') },
    { kind: 'ASSIGN', title: t('sourcing.mailAssign') },
    { kind: 'QUOTE', title: t('sourcing.mailQuote') },
  ];

  return (
    <section className="space-y-6" aria-label="Master Code and Purchaser">
      {roles.map(({ role, title, hint }) => (
        <div key={role} className="space-y-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">{title} <SavedBy storageKey={CONTACTS_KEY} /></h3>
          <DataGrid
            label={title}
            columns={columns}
            rows={contacts[role] ?? []}
            rowKey={(c) => c.employeeId}
            keyColumn="employeeId"
            canEdit={canEdit}
            onSave={saver(role)}
            height={220}
            hint={hint}
          />
        </div>
      ))}

      <MailTestBlock />

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {mails.map(({ kind, title }) => {
          const tpl = templates[kind] ?? DEFAULT_TEMPLATES[kind];
          return (
            <div key={kind} className="p-4 rounded-2xl bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2 text-xs" aria-label={title}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                  <Mail className="w-4 h-4 text-indigo-600" />
                  {title} <SavedBy storageKey={TEMPLATES_KEY} />
                </div>
                {canEdit && (
                  <button type="button" onClick={() => setTemplate(kind, DEFAULT_TEMPLATES[kind])} className="flex items-center gap-1 text-slate-500 hover:text-indigo-600 dark:text-slate-400">
                    <RotateCcw className="w-3.5 h-3.5" /> {t('sourcing.default')}
                  </button>
                )}
              </div>
              <label className={labelClass} htmlFor={`tpl-${kind}-subject`}>{t('sourcing.subject')}</label>
              <input id={`tpl-${kind}-subject`} value={tpl.subject} onChange={(e) => setTemplate(kind, { subject: e.target.value })} className={inputClass} disabled={!canEdit} />
              <label className={labelClass} htmlFor={`tpl-${kind}-body`}>{t('sourcing.body')}</label>
              <textarea id={`tpl-${kind}-body`} rows={11} value={tpl.body} onChange={(e) => setTemplate(kind, { body: e.target.value })} className={`${inputClass} font-mono`} disabled={!canEdit} />
              {canEdit && (
                <div className="flex flex-wrap gap-1" aria-label={t('sourcing.insertPlaceholder')}>
                  {MAIL_VARS.map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => {
                        // At the cursor of the body (its end when it has no focus yet).
                        const el = document.getElementById(`tpl-${kind}-body`) as HTMLTextAreaElement | null;
                        const at = el?.selectionStart ?? tpl.body.length;
                        setTemplate(kind, { body: `${tpl.body.slice(0, at)}{${v}}${tpl.body.slice(el?.selectionEnd ?? at)}` });
                      }}
                      className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono text-[10px] hover:bg-indigo-100"
                    >
                      {`{${v}}`}
                    </button>
                  ))}
                </div>
              )}
              {(() => {
                const unknown = unknownMailVars(`${tpl.subject} ${tpl.body}`);
                return unknown.length ? (
                  <p role="alert" className="text-[11px] text-amber-700 dark:text-amber-300">
                    {t('sourcing.unknownPlaceholders')}
                    {unknown.map((u) => `{${u}}`).join(' ')}
                  </p>
                ) : null;
              })()}
            </div>
          );
        })}
      </div>
      <p className="text-[11px] text-slate-500 dark:text-slate-400">
        {t('sourcing.placeholders')}
        {MAIL_VARS.map((v) => `{${v}}`).join(' ')}
        {t('sourcing.placeholdersNote')}
      </p>
    </section>
  );
};
