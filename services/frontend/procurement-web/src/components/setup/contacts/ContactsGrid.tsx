import React from 'react';
import { Contact, Trash2, Undo2 } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { EmptyState } from '../../common/EmptyState';
import { buttonClass } from '../../common/Drawer';
import { smallInput } from '../organisation/orgCells';
import { DutyChips, MUTED } from '../people/peopleCells';
import type { ContactLine, ContactValues } from './contactsDraft';
import type { ContactsEditor } from './useContactsEditor';

const COLUMNS = 6;

interface CellProps {
  line: ContactLine;
  disabled: boolean;
  onChange: (patch: Partial<ContactValues>) => void;
}

/** Employee number and name; below, active and the job title. */
const PersonCell: React.FC<CellProps> = ({ line, disabled, onChange }) => {
  const { t } = useLanguage();
  const c = line.contact;
  return (
    <>
      <div className="flex items-center gap-1.5 min-w-0">
        <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300 shrink-0">{c.employee_no}</span>
        <span className="font-semibold text-slate-800 dark:text-slate-100 truncate" title={c.name}>{c.name}</span>
      </div>
      <div className="flex items-center gap-1.5 min-w-0">
        <label className="inline-flex items-center gap-1 shrink-0 text-[10px] text-slate-600 dark:text-slate-300">
          <input type="checkbox" checked={line.values.isActive} disabled={disabled} onChange={(e) => onChange({ isActive: e.target.checked })} aria-label={t('setup.people.edit.activeOf', { name: c.name })} />
          {t('setup.people.edit.col.active')}
        </label>
        <span className={MUTED} title={c.job_title}>{c.job_title || '—'}</span>
      </div>
    </>
  );
};

/** The address mailed (blank: the person's own, shown as the placeholder), then the CC. */
const MailCell: React.FC<CellProps> = ({ line, disabled, onChange }) => {
  const { t } = useLanguage();
  const { contactEmail, contactCc } = line.values;
  const name = line.contact.name;
  return (
    <div className="space-y-1">
      <input value={contactEmail} disabled={disabled} onChange={(e) => onChange({ contactEmail: e.target.value })} title={contactEmail || line.contact.email} placeholder={line.contact.email || t('sourcing.setup.edit.noEmail')} aria-label={t('sourcing.setup.edit.emailOf', { name })} className={smallInput} />
      <textarea
        rows={contactCc.includes(';') ? 2 : 1}
        value={contactCc}
        disabled={disabled}
        onChange={(e) => onChange({ contactCc: e.target.value })}
        title={contactCc || undefined}
        placeholder="CC"
        aria-label={t('setup.people.edit.ccOf', { name })}
        className={`${smallInput} resize-y break-all leading-snug`}
      />
    </div>
  );
};

/** The EMS person id Check EMS matches the buyer with; a missing one is said in amber. */
const EmsCell: React.FC<{ line: ContactLine }> = ({ line }) => {
  const { t } = useLanguage();
  const id = line.contact.ems_person_id;
  return id ? (
    <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">{id}</span>
  ) : (
    <span className="text-amber-700 dark:text-amber-300" title={t('sourcing.setup.emsMissing')}>{t('sourcing.setup.noEms')}</span>
  );
};

interface RowProps {
  line: ContactLine;
  editor: ContactsEditor;
  canEdit: boolean;
}

const RowAction: React.FC<RowProps> = ({ line, editor }) => {
  const { t } = useLanguage();
  if (line.deleted) {
    return (
      <button type="button" onClick={() => editor.restore(line.key)} className={buttonClass.ghost} title={t('setup.org.restore')} aria-label={t('setup.org.restore')}>
        <Undo2 className="w-3.5 h-3.5" />
      </button>
    );
  }
  return (
    <button type="button" onClick={() => editor.remove([line.key])} className={`${buttonClass.ghost} hover:!text-rose-600`} title={t('common.delete')} aria-label={t('setup.people.edit.deleteOf', { name: line.contact.name })}>
      <Trash2 className="w-3.5 h-3.5" />
    </button>
  );
};

const ContactRow: React.FC<RowProps> = (props) => {
  const { t } = useLanguage();
  const { line, editor, canEdit } = props;
  const error = editor.errors.get(line.key);
  const cell = { line, disabled: !canEdit || line.deleted, onChange: (patch: Partial<ContactValues>) => editor.update(line.key, patch) };
  const tint = line.deleted ? 'opacity-50 line-through' : line.changed ? 'bg-blue-50/60 dark:bg-blue-950/30' : '';
  return (
    <tr className={`align-top ${tint}`}>
      {canEdit && (
        <td className="py-1.5 pl-3 pr-1">
          <input type="checkbox" checked={editor.selection.selected.has(line.key)} onChange={() => editor.selection.toggle(line.key)} aria-label={t('setup.selectRow', { name: line.contact.name })} />
        </td>
      )}
      <td className="py-1.5 px-2">
        <PersonCell {...cell} />
        {error && <p role="alert" className="mt-1 text-[11px] text-rose-600 dark:text-rose-300">{error}</p>}
      </td>
      <td className="py-1.5 px-2">
        <DutyChips duties={line.values.duties} name={line.contact.name} disabled={cell.disabled} onChange={(duties) => cell.onChange({ duties })} />
      </td>
      <td className="py-1.5 px-2"><MailCell {...cell} /></td>
      <td className="py-1.5 px-2"><EmsCell line={line} /></td>
      <td className="py-1.5 px-2 text-right">{canEdit && <RowAction {...props} />}</td>
    </tr>
  );
};

/** One person per row: tasks, contact addresses and active edited in place. */
export const ContactsGrid: React.FC<{ editor: ContactsEditor; canEdit: boolean; emptyText: string }> = ({ editor, canEdit, emptyText }) => {
  const { t } = useLanguage();
  const { rows, selection } = editor;
  const allSelected = rows.length > 0 && rows.every((l) => selection.selected.has(l.key));
  return (
    <div className="overflow-auto max-h-[calc(100vh-260px)]">
      <table className="w-full min-w-[1040px] table-fixed text-left text-xs" aria-label={t('sourcing.setup.tab')}>
        <thead className="sticky top-0 z-[2] bg-slate-50 dark:bg-slate-800 text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
          <tr>
            {canEdit && (
              <th className="w-8 pl-3 pr-1 py-2">
                <input type="checkbox" checked={allSelected} onChange={selection.toggleAll} aria-label={t('setup.selectAll')} />
              </th>
            )}
            <th className="py-2 px-2 w-72">{t('setup.people.edit.col.person')}</th>
            <th className="py-2 px-2">{t('setup.people.edit.col.duties')}</th>
            <th className="py-2 px-2 w-72">{t('sourcing.setup.col.email')}</th>
            <th className="py-2 px-2 w-28">{t('sourcing.setup.col.ems')}</th>
            <th className="py-2 px-2 w-12" aria-label={t('setup.org.col.actions')} />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {rows.length === 0 ? (
            <EmptyState icon={Contact} colSpan={canEdit ? COLUMNS : COLUMNS - 1}>{emptyText}</EmptyState>
          ) : (
            rows.map((line) => <ContactRow key={line.key} line={line} editor={editor} canEdit={canEdit} />)
          )}
        </tbody>
      </table>
    </div>
  );
};
