import React, { useState } from 'react';
import { Contact, Trash2, Undo2 } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { EmptyState } from '../../common/EmptyState';
import { Drawer, buttonClass, inputClass, labelClass } from '../../common/Drawer';
import { DutyChips, dutyLabel } from '../people/peopleCells';
import type { ContactLine, ContactValues } from './contactsDraft';
import type { ContactsEditor } from './useContactsEditor';

const COLUMNS = 6;

const ContactDrawer: React.FC<{ line: ContactLine; editor: ContactsEditor; canEdit: boolean; onClose: () => void }> = ({ line, editor, canEdit, onClose }) => {
  const { t } = useLanguage();
  const c = line.contact;
  const disabled = !canEdit || line.deleted;
  const error = editor.errors.get(line.key);
  const update = (patch: Partial<ContactValues>) => editor.update(line.key, patch);

  return (
    <Drawer
      open
      onClose={onClose}
      title={`${c.employee_no} · ${c.name}`}
      subtitle={c.job_title || undefined}
      width="max-w-md"
      footer={
        <div className="flex items-center justify-between gap-2">
          {canEdit ? (
            line.deleted ? (
              <button type="button" onClick={() => editor.restore(line.key)} className={buttonClass.secondary}>
                <Undo2 className="w-3.5 h-3.5" /> {t('setup.org.restore')}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  editor.remove([line.key]);
                  onClose();
                }}
                className={buttonClass.danger}
              >
                <Trash2 className="w-3.5 h-3.5" /> {t('common.delete')}
              </button>
            )
          ) : (
            <span />
          )}
          <button type="button" onClick={onClose} className={buttonClass.primary}>
            {t('common.done')}
          </button>
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        {error && <p role="alert" className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300">{error}</p>}
        <label className="inline-flex items-center gap-2 font-medium text-slate-700 dark:text-slate-200">
          <input
            type="checkbox"
            checked={line.values.isActive}
            disabled={disabled}
            onChange={(e) => update({ isActive: e.target.checked })}
            aria-label={t('setup.people.edit.activeOf', { name: c.name })}
          />
          {t('setup.people.edit.col.active')}
        </label>
        <div>
          <span className={labelClass}>{t('setup.people.edit.col.duties')}</span>
          <DutyChips duties={line.values.duties} name={c.name} disabled={disabled} onChange={(duties) => update({ duties })} />
        </div>
        <div>
          <label className={labelClass}>{t('sourcing.setup.col.email')}</label>
          <input
            value={line.values.contactEmail}
            disabled={disabled}
            onChange={(e) => update({ contactEmail: e.target.value })}
            placeholder={c.email || t('sourcing.setup.edit.noEmail')}
            aria-label={t('sourcing.setup.edit.emailOf', { name: c.name })}
            className={inputClass}
          />
        </div>
        <div>
          <label className={labelClass}>CC</label>
          <textarea
            rows={2}
            value={line.values.contactCc}
            disabled={disabled}
            onChange={(e) => update({ contactCc: e.target.value })}
            placeholder="a@example.com; b@example.com"
            aria-label={t('setup.people.edit.ccOf', { name: c.name })}
            className={`${inputClass} resize-y`}
          />
        </div>
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
          <span className={labelClass}>{t('sourcing.setup.col.ems')}</span>
          {c.ems_person_id ? (
            <span className="font-mono text-slate-700 dark:text-slate-300">{c.ems_person_id}</span>
          ) : (
            <span className="text-amber-700 dark:text-amber-300">{t('sourcing.setup.noEms')} — {t('sourcing.setup.emsMissing')}</span>
          )}
        </div>
      </div>
    </Drawer>
  );
};

/** Clean read-only contacts table; click any row to edit tasks, emails and active status in a Drawer. */
export const ContactsGrid: React.FC<{ editor: ContactsEditor; canEdit: boolean; emptyText: string }> = ({ editor, canEdit, emptyText }) => {
  const { t } = useLanguage();
  const { rows, selection } = editor;
  const [openKey, setOpenKey] = useState<string | null>(null);
  const openLine = openKey ? rows.find((l) => l.key === openKey) ?? null : null;
  const allSelected = rows.length > 0 && rows.every((l) => selection.selected.has(l.key));

  return (
    <>
      <div className="overflow-auto max-h-[calc(100vh-260px)]">
        <table className="w-full text-left text-xs" aria-label={t('sourcing.setup.tab')}>
          <thead className="sticky top-0 z-[2] bg-slate-50 dark:bg-slate-800 text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
            <tr>
              {canEdit && (
                <th className="w-9 pl-4 pr-1 py-2.5">
                  <input type="checkbox" checked={allSelected} onChange={selection.toggleAll} aria-label={t('setup.selectAll')} />
                </th>
              )}
              <th className="py-2.5 px-3 w-64">{t('setup.people.edit.col.person')}</th>
              <th className="py-2.5 px-3">{t('setup.people.edit.col.duties')}</th>
              <th className="py-2.5 px-3 w-64">{t('sourcing.setup.col.email')}</th>
              <th className="py-2.5 px-3 w-64">CC</th>
              <th className="py-2.5 pl-3 pr-4 w-24">{t('sourcing.setup.col.ems')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows.length === 0 ? (
              <EmptyState icon={Contact} colSpan={canEdit ? COLUMNS : COLUMNS - 1}>{emptyText}</EmptyState>
            ) : (
              rows.map((line) => {
                const c = line.contact;
                const error = editor.errors.get(line.key);
                const mail = line.values.contactEmail || c.email;
                const tint = line.deleted
                  ? 'opacity-50 line-through'
                  : line.changed
                    ? 'bg-blue-50/60 dark:bg-blue-950/30'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40';
                return (
                  <tr key={line.key} onClick={() => setOpenKey(line.key)} className={`cursor-pointer transition-colors ${tint}`}>
                    {canEdit && (
                      <td className="py-2.5 pl-4 pr-1" onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" checked={selection.selected.has(line.key)} onChange={() => selection.toggle(line.key)} aria-label={t('setup.selectRow', { name: c.name })} />
                      </td>
                    )}
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">{c.employee_no}</span>
                        <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">{c.name}</span>
                        {!line.values.isActive && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-medium text-slate-500 dark:text-slate-400 shrink-0">{t('common.inactive')}</span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{c.job_title || '—'}</div>
                      {error && <p role="alert" className="mt-1 text-[11px] text-rose-600 dark:text-rose-300">{error}</p>}
                    </td>
                    <td className="py-2.5 px-3">
                      {line.values.duties.length ? (
                        <div className="flex flex-wrap gap-1">
                          {line.values.duties.map((code) => (
                            <span key={code} className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap">
                              {dutyLabel(code, t)}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200 truncate" title={mail || undefined}>{mail || '—'}</td>
                    <td className="py-2.5 px-3 text-slate-500 dark:text-slate-400 truncate" title={line.values.contactCc || undefined}>{line.values.contactCc || '—'}</td>
                    <td className="py-2.5 pl-3 pr-4 whitespace-nowrap">
                      {c.ems_person_id ? (
                        <span className="font-mono text-slate-600 dark:text-slate-300">{c.ems_person_id}</span>
                      ) : (
                        <span className="text-amber-700 dark:text-amber-300 text-[11px]" title={t('sourcing.setup.emsMissing')}>{t('sourcing.setup.noEms')}</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {openLine && <ContactDrawer line={openLine} editor={editor} canEdit={canEdit} onClose={() => setOpenKey(null)} />}
    </>
  );
};
