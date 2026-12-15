import React, { useCallback, useMemo } from 'react';
import { useLanguage } from '../../../context/LanguageContext';
import { usePersistentState } from '../../../hooks/usePersistentState';
import { useToast } from '../../common/Toast';
import { DataGrid } from '../../grid/DataGrid';
import { MailTestBlock } from './MailTestBlock';
import type { GridChanges, GridColumn, GridSaveError } from '../../grid/types';
import { usePermissions } from '../../../hooks/usePermissions';
import { CONTACTS_KEY, DEFAULT_CONTACTS, EMPTY_CONTACTS, type ContactRole, type SourcingContact, type SourcingContacts } from '../../../utils/sourcing';
import { SavedBy } from './SavedBy';
import { usePersonLookup } from '../../setup/contacts/usePersonLookup';
import { MailTemplates } from '../../setup/contacts/MailTemplates';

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
  // A contact is a person of People: the employee number fills the name and e-mail; EMS gives the personId.
  const lookup = usePersonLookup();
  const [contacts, setContacts] = usePersistentState<SourcingContacts>(CONTACTS_KEY, DEFAULT_CONTACTS);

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
          const { person, ems } = await lookup(no);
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
    [setContacts, notify, t, lookup],
  );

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

      <MailTemplates canEdit={canEdit} />
    </section>
  );
};
