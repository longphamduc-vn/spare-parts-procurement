import React, { useState } from 'react';
import { AlertTriangle, Contact } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useDownloadTable } from '../../../hooks/useDownloadTable';
import { usePermissions } from '../../../hooks/usePermissions';
import { downloadCsv, stampedFileName } from '../../../utils/csv';
import { EmptyState } from '../../common/EmptyState';
import { Panel } from '../../common/Panel';
import { FindInput } from '../../common/FindInput';
import { FilterChips } from '../../common/FilterChips';
import { ReadOnlyNotice } from '../../common/Tabs';
import type { SectionTabs } from '../sectionTabs';
import { CONTACT_CHIPS, type ContactRow } from './contactModel';
import { ContactDrawer } from './ContactDrawer';
import { ContactEmsModal } from './ContactEmsModal';
import { ContactsImportModal } from './ContactsImportModal';
import { contactExportRows, contactTemplateFile } from './contactsImportFormat';
import { ContactsToolbar } from './ContactsToolbar';
import { MailSettingsDrawer } from './MailSettingsDrawer';
import { ROLE_LABEL, useContacts } from './useContacts';
import { useContactsEmsRefresh } from './useContactsEmsRefresh';

const CELL = 'px-3 py-2 truncate';
const MUTED = `${CELL} text-slate-500 dark:text-slate-400`;
const ROLE_TONE = {
  MASTER_CODE: 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300',
  PURCHASER: 'bg-indigo-50 text-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300',
} as const;

const ContactTable: React.FC<{ rows: readonly ContactRow[]; onOpen: (id: string) => void; emptyText: string }> = ({ rows, onOpen, emptyText }) => {
  const { t } = useLanguage();
  const cols = ['role', 'employeeId', 'name', 'email', 'scope', 'ems', 'active'] as const;
  const widths: Record<(typeof cols)[number], string> = { role: 'w-28', employeeId: 'w-24', name: 'w-44', email: '', scope: 'w-40', ems: 'w-28', active: 'w-20' };
  return (
    <table className="w-full table-fixed text-left text-xs" aria-label={t('sourcing.setup.tab')}>
      <thead className="bg-slate-50 dark:bg-slate-800/60 text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
        <tr>{cols.map((c) => <th key={c} className={`px-3 py-2 ${widths[c]}`}>{t(`sourcing.setup.col.${c}`)}</th>)}</tr>
      </thead>
      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-[11px]">
        {rows.map(({ id, role, contact: c }) => (
          <tr key={id} onClick={() => onOpen(id)} className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40">
            <td className={CELL}><span className={`px-1.5 py-0.5 rounded font-semibold ${ROLE_TONE[role]}`}>{ROLE_LABEL[role]}</span></td>
            <td className={`${CELL} font-mono`}>{c.employeeId}</td>
            <td className={`${CELL} font-bold text-slate-800 dark:text-slate-100`}>{c.name}</td>
            <td className={MUTED} title={[c.email, c.cc].filter(Boolean).join(' · CC ')}>
              {c.email}
              {c.cc && ` · CC ${c.cc.split(';').length}`}
            </td>
            <td className={MUTED} title={c.scope.join('; ')}>{c.scope.length ? c.scope.join('; ') : t('sourcing.setup.allGroups')}</td>
            <td className={c.emsPersonId ? MUTED : `${CELL} text-amber-700 dark:text-amber-300`}>{c.emsPersonId ? `✓ ${c.emsPersonId}` : `⚠ ${t('sourcing.setup.noEms')}`}</td>
            <td className={MUTED}>{c.active ? t('sourcing.setup.yes') : t('sourcing.setup.no')}</td>
          </tr>
        ))}
        {!rows.length && (
          <EmptyState icon={Contact} colSpan={cols.length}>
            {emptyText}
          </EmptyState>
        )}
      </tbody>
    </table>
  );
};

type Contacts = ReturnType<typeof useContacts>;

/** Chips, a failed load said aloud with Retry, then the contacts. */
const ContactResults: React.FC<{ c: Contacts }> = ({ c }) => {
  const { t } = useLanguage();
  const emptyText = c.loading ? t('common.loading') : c.all.length ? t('sourcing.setup.noMatch') : t('sourcing.setup.empty');
  return (
    <Panel className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-1.5 px-3 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40">
        <FilterChips
          chips={CONTACT_CHIPS.map((id) => ({ id, label: t(`sourcing.setup.chip.${id}`), count: c.counts[id] }))}
          active={c.chip}
          onChange={c.setChip}
          ariaLabel={t('setup.filters')}
        />
      </div>
      {c.loadError && (
        <div role="alert" className="flex items-center gap-2 px-3 py-2 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span className="flex-1">{t('setup.loadFailed', { error: c.loadError })}</span>
          <button type="button" onClick={() => void c.reload()} className="font-semibold hover:underline">
            {t('setup.retry')}
          </button>
        </div>
      )}
      <ContactTable rows={c.rows} onOpen={c.setOpen} emptyText={emptyText} />
    </Panel>
  );
};

type Dialog = 'ems' | 'import' | 'mail' | null;

/** Settings › Contacts: who LEC mails to activate a Stop PO code (Master Code) or to quote a code (Purchaser). */
export const ContactsPage: React.FC<{ sections?: SectionTabs }> = ({ sections }) => {
  const { t } = useLanguage();
  const { session } = useAuth();
  const canEdit = usePermissions().editSourcing;
  const c = useContacts();
  const refresh = useContactsEmsRefresh(canEdit, c.reload);
  const download = useDownloadTable();
  const [dialog, setDialog] = useState<Dialog>(null);
  const close = () => setDialog(null);

  return (
    <div className="space-y-4 w-full max-w-full overflow-hidden text-xs">
      {!canEdit && <ReadOnlyNotice>{t('sourcing.setup.readOnly')}</ReadOnlyNotice>}
      <ContactsToolbar
        c={c}
        sections={sections}
        actions={{
          onExport: () => downloadCsv(stampedFileName('contacts_export', 'csv'), contactExportRows(c.rows)),
          onTemplate: canEdit ? () => download(contactTemplateFile().fileName, contactTemplateFile().rows, t('sourcing.setup.import.title')) : undefined,
          onImport: canEdit ? () => setDialog('import') : undefined,
          refresh,
          onMail: () => setDialog('mail'),
          onNew: canEdit ? () => c.setOpen(null) : undefined,
          onEms: canEdit && session ? () => setDialog('ems') : undefined,
        }}
      />
      <Panel className="p-3">
        <FindInput value={c.find} onChange={c.setFind} placeholder={t('sourcing.setup.findPlaceholder')} aria-label={t('setup.find')} clearLabel={t('setup.clearFind')} />
      </Panel>
      <ContactResults c={c} />
      {c.open !== undefined && (
        <ContactDrawer key={c.open ?? 'new'} row={c.current} canEdit={canEdit} onSave={c.save} onDelete={c.remove} onClose={() => c.setOpen(undefined)} />
      )}
      {dialog === 'mail' && <MailSettingsDrawer canEdit={canEdit} onClose={close} />}
      {dialog === 'ems' && <ContactEmsModal existing={c.contacts} onAdd={c.saveMany} onClose={close} />}
      {dialog === 'import' && <ContactsImportModal existing={c.contacts} onSave={c.saveMany} onClose={close} />}
    </div>
  );
};
