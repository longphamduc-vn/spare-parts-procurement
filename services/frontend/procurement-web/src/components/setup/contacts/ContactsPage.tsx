import React, { useState } from 'react';
import { Contact, Download, Mail, Plus } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { usePermissions } from '../../../hooks/usePermissions';
import { downloadCsv, stampedFileName } from '../../../utils/csv';
import { PageToolbar } from '../../common/PageToolbar';
import { Panel } from '../../common/Panel';
import { FindInput } from '../../common/FindInput';
import { FilterChips } from '../../common/FilterChips';
import { ReadOnlyNotice } from '../../common/Tabs';
import { Drawer, buttonClass } from '../../common/Drawer';
import { MailTestBlock } from '../../views/settings/MailTestBlock';
import type { SectionTabs } from '../sectionTabs';
import { CONTACT_CHIPS, contactCsvRows, type ContactRow } from './contactModel';
import { ContactDrawer } from './ContactDrawer';
import { MailTemplates } from './MailTemplates';
import { ROLE_LABEL, useContacts } from './useContacts';

const CELL = 'px-3 py-2 truncate';
const MUTED = `${CELL} text-slate-500 dark:text-slate-400`;
const SECONDARY = `${buttonClass.secondary} whitespace-nowrap`;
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
          <tr>
            <td colSpan={cols.length} className="px-3 py-8 text-center text-slate-500 dark:text-slate-400">{emptyText}</td>
          </tr>
        )}
      </tbody>
    </table>
  );
};

/** The mails sent to the contacts and a test send, in one drawer. */
const MailDrawer: React.FC<{ canEdit: boolean; onClose: () => void }> = ({ canEdit, onClose }) => {
  const { t } = useLanguage();
  return (
    <Drawer open onClose={onClose} title={t('sourcing.setup.mailTitle')} subtitle={t('sourcing.setup.mailSubtitle')} width="max-w-3xl">
      <div className="space-y-4 text-xs">
        <MailTestBlock />
        <MailTemplates canEdit={canEdit} />
      </div>
    </Drawer>
  );
};

type Contacts = ReturnType<typeof useContacts>;

const ContactsToolbar: React.FC<{ c: Contacts; sections?: SectionTabs; canEdit: boolean; onMail: () => void }> = ({ c, sections, canEdit, onMail }) => {
  const { t } = useLanguage();
  return (
    <PageToolbar
        tabs={sections?.tabs ?? [{ id: 'contacts', label: t('sourcing.setup.tab'), icon: <Contact className="w-4 h-4" /> }]}
        active={sections?.active ?? 'contacts'}
        onChange={sections?.onChange}
        ariaLabel={sections?.ariaLabel}
        count={t('sourcing.setup.count', { shown: c.rows.length, total: c.all.length })}
        actions={
          <>
            <button type="button" onClick={() => downloadCsv(stampedFileName('contacts_export', 'csv'), contactCsvRows(c.rows))} disabled={!c.rows.length} className={SECONDARY}>
              <Download className="w-3.5 h-3.5" /> {t('common.export')}
            </button>
            <button type="button" onClick={onMail} className={SECONDARY}>
              <Mail className="w-3.5 h-3.5" /> {t('sourcing.setup.mail')}
            </button>
            {canEdit && (
              <button type="button" onClick={() => c.setOpen(null)} className={`${buttonClass.primary} whitespace-nowrap`}>
                <Plus className="w-3.5 h-3.5" /> {t('sourcing.setup.new')}
              </button>
            )}
          </>
        }
      />
  );
};

/** Settings › Contacts: who LEC mails to activate a Stop PO code (Master Code) or to quote a code (Purchaser). */
export const ContactsPage: React.FC<{ sections?: SectionTabs }> = ({ sections }) => {
  const { t } = useLanguage();
  const canEdit = usePermissions().editSourcing;
  const c = useContacts();
  const [mailOpen, setMailOpen] = useState(false);
  const emptyText = c.all.length ? t('sourcing.setup.noMatch') : t('sourcing.setup.empty');

  return (
    <div className="space-y-4 w-full max-w-full overflow-hidden text-xs">
      {!canEdit && <ReadOnlyNotice>{t('sourcing.setup.readOnly')}</ReadOnlyNotice>}
      <ContactsToolbar c={c} sections={sections} canEdit={canEdit} onMail={() => setMailOpen(true)} />
      <Panel className="p-3">
        <FindInput value={c.find} onChange={c.setFind} placeholder={t('sourcing.setup.findPlaceholder')} aria-label={t('setup.find')} clearLabel={t('setup.clearFind')} />
      </Panel>
      <Panel className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-1.5 px-3 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40">
          <FilterChips
            chips={CONTACT_CHIPS.map((id) => ({ id, label: t(`sourcing.setup.chip.${id}`), count: c.counts[id] }))}
            active={c.chip}
            onChange={c.setChip}
            ariaLabel={t('setup.filters')}
          />
        </div>
        <ContactTable rows={c.rows} onOpen={c.setOpen} emptyText={emptyText} />
      </Panel>
      {c.open !== undefined && (
        <ContactDrawer key={c.open ?? 'new'} row={c.current} canEdit={canEdit} onSave={c.save} onDelete={c.remove} onClose={() => c.setOpen(undefined)} />
      )}
      {mailOpen && <MailDrawer canEdit={canEdit} onClose={() => setMailOpen(false)} />}
    </div>
  );
};
