import React, { useState } from 'react';
import { CloudDownload, X } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { contactsApi } from '../../../services/contactsApi';
import type { EmsEmployee } from '../../../services/procurementApi';
import type { ContactRole, SourcingContacts } from '../../../utils/sourcing';
import { buttonClass } from '../../common/Drawer';
import { useToast } from '../../common/Toast';
import { EmsDirectorySearch } from '../emsDirectory/EmsDirectorySearch';
import { CONTACT_ROLES } from './contactModel';
import { emsSaves } from './contactsImportFormat';
import type { ContactSave } from './useSourcingContacts';
import { ROLE_LABEL } from './useContacts';

export interface ContactEmsModalProps {
  existing: SourcingContacts;
  /** An error text, or null when saved. */
  onAdd: (items: ContactSave[]) => Promise<string | null>;
  onClose: () => void;
}

const CELL = 'px-2 py-1.5 truncate';

const Results: React.FC<{ found: readonly EmsEmployee[]; inList: (no: string) => boolean; picked: ReadonlySet<string>; onToggle: (no: string) => void }> = ({ found, inList, picked, onToggle }) => {
  const { t } = useLanguage();
  if (!found.length) return <p className="py-10 text-center text-slate-500 dark:text-slate-400">{t('people.emsNone', 'EMS found nobody.')}</p>;
  return (
    <table className="w-full table-fixed text-left text-[11px]">
      <thead className="bg-slate-50 dark:bg-slate-800/60 text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
        <tr>
          <th className="px-2 py-1.5 w-8" aria-label={t('sourcing.setup.ems.pick')} />
          <th className="px-2 py-1.5 w-24">{t('sourcing.setup.col.employeeId')}</th>
          <th className="px-2 py-1.5 w-44">{t('sourcing.setup.col.name')}</th>
          <th className="px-2 py-1.5">{t('sourcing.setup.col.email')}</th>
          <th className="px-2 py-1.5 w-52">{t('people.department', 'Department')}</th>
          <th className="px-2 py-1.5 w-24">{t('importer.colStatus')}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
        {found.map((e) => (
          <tr key={e.employee_no} onClick={() => onToggle(e.employee_no)} className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40">
            <td className={CELL}>
              <input type="checkbox" checked={picked.has(e.employee_no)} onChange={() => onToggle(e.employee_no)} onClick={(ev) => ev.stopPropagation()} aria-label={e.employee_no} />
            </td>
            <td className={`${CELL} font-mono`}>{e.employee_no}</td>
            <td className={`${CELL} font-bold text-slate-800 dark:text-slate-100`} title={e.name}>{e.name}</td>
            <td className={`${CELL} text-slate-500 dark:text-slate-400`} title={e.email}>{e.email || '—'}</td>
            <td className={`${CELL} text-slate-500 dark:text-slate-400`} title={e.department}>{e.department || '—'}</td>
            <td className={`${CELL} text-slate-500 dark:text-slate-400`}>{inList(e.employee_no) ? t('people.inList', 'In list') : t('importer.statusNEW')}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
};

const RolePicker: React.FC<{ role: ContactRole; onChange: (r: ContactRole) => void }> = ({ role, onChange }) => {
  const { t } = useLanguage();
  return (
    <fieldset className="flex items-center gap-4">
      <legend className="sr-only">{t('sourcing.setup.col.role')}</legend>
      <span className="font-bold text-slate-700 dark:text-slate-200">{t('sourcing.setup.ems.addAs')}</span>
      {CONTACT_ROLES.map((r) => (
        <label key={r} className="flex items-center gap-1.5">
          <input type="radio" name="ems-contact-role" checked={role === r} onChange={() => onChange(r)} /> {ROLE_LABEL[r]}
        </label>
      ))}
    </fieldset>
  );
};

const ModalHeader: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { t } = useLanguage();
  return (
    <div className="flex items-start justify-between p-5 pb-3 border-b border-slate-200 dark:border-slate-800">
      <div>
        <h3 className="font-bold text-slate-900 dark:text-slate-100 text-base flex items-center gap-2">
          <CloudDownload className="w-5 h-5 text-blue-600" /> {t('sourcing.setup.ems.title')}
        </h3>
        <p className="text-slate-500 dark:text-slate-400 mt-0.5">{t('sourcing.setup.ems.intro')}</p>
      </div>
      <button type="button" onClick={onClose} aria-label={t('common.close')} className="text-slate-500 hover:text-slate-700 dark:text-slate-400 p-1 rounded-lg">
        <X className="w-5 h-5" />
      </button>
    </div>
  );
};

/** Settings › Contacts › Add from EMS: search the EMS directory, pick people, add them under one role. */
export const ContactEmsModal: React.FC<ContactEmsModalProps> = ({ existing, onAdd, onClose }) => {
  const { t } = useLanguage();
  const notify = useToast();
  const [role, setRole] = useState<ContactRole>('PURCHASER');
  const [found, setFound] = useState<EmsEmployee[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inList = (no: string) => (existing[role] ?? []).some((c) => c.employeeId === no.toUpperCase());

  const showResults = (employees: EmsEmployee[]) => {
    setFound(employees);
    setPicked(new Set(employees.filter((e) => !inList(e.employee_no)).map((e) => e.employee_no)));
  };
  const toggle = (no: string) => setPicked((s) => (s.has(no) ? new Set([...s].filter((x) => x !== no)) : new Set([...s, no])));
  const add = async () => {
    setBusy(true);
    setError(null);
    const failed = await onAdd(emsSaves(role, (found ?? []).filter((e) => picked.has(e.employee_no)), existing));
    setBusy(false);
    if (failed) return setError(failed);
    notify(t('sourcing.setup.ems.added', { n: picked.size, role: ROLE_LABEL[role] }));
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fadeIn">
      <div role="dialog" aria-label={t('sourcing.setup.ems.title')} className="bg-surface dark:bg-slate-900 rounded-2xl max-w-5xl w-full max-h-[92vh] flex flex-col border border-slate-200 dark:border-slate-800 shadow-2xl text-xs">
        <ModalHeader onClose={onClose} />
        <div className="p-5 pb-3 space-y-3">
          <RolePicker role={role} onChange={setRole} />
          <EmsDirectorySearch run={contactsApi.emsSearch} onResults={showResults} />
          {error && <p role="alert" className="px-3 py-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300">{error}</p>}
        </div>
        <div className="flex-1 overflow-auto px-5">
          {found === null ? <p className="py-10 text-center text-slate-500 dark:text-slate-400">{t('people.emsHint', 'Enter a department, a name or an employee number, then search.')}</p> : <Results found={found} inList={inList} picked={picked} onToggle={toggle} />}
        </div>
        <div className="flex justify-end gap-2 p-4 border-t border-slate-200 dark:border-slate-800">
          <button type="button" onClick={onClose} className={buttonClass.secondary}>{t('common.cancel')}</button>
          <button type="button" onClick={() => void add()} disabled={busy || !picked.size} title={picked.size ? undefined : t('sourcing.setup.ems.pickFirst')} className={buttonClass.primary}>
            {t('sourcing.setup.ems.add', { n: picked.size, role: ROLE_LABEL[role] })}
          </button>
        </div>
      </div>
    </div>
  );
};
