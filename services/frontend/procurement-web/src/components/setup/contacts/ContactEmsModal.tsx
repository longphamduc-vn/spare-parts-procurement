import React, { useState } from 'react';
import { CloudDownload } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { contactsApi } from '../../../services/contactsApi';
import type { EmsEmployee } from '../../../services/procurementApi';
import type { ContactRole, SourcingContacts } from '../../../utils/sourcing';
import { Modal } from '../../common/Modal';
import { buttonClass } from '../../common/Drawer';
import { useToast } from '../../common/Toast';
import { EmsDirectorySearch } from '../emsDirectory/EmsDirectorySearch';
import { CONTACT_ROLES, ROLE_LABEL } from './contactModel';
import { emsSaves } from './contactsEms';
import type { ContactSave } from './useSourcingContacts';

export interface ContactEmsModalProps {
  existing: SourcingContacts;
  /** An error text, or null when saved. */
  onAdd: (items: ContactSave[]) => Promise<string | null>;
  onClose: () => void;
}

const CELL = 'px-2 py-1.5 truncate';

const Results: React.FC<{
  found: readonly EmsEmployee[];
  inList: (no: string) => boolean;
  picked: ReadonlySet<string>;
  onToggle: (no: string) => void;
  onToggleAll: () => void;
}> = ({ found, inList, picked, onToggle, onToggleAll }) => {
  const { t } = useLanguage();
  if (!found.length) return <p className="py-10 text-center text-slate-500 dark:text-slate-400">{t('people.emsNone', 'EMS found nobody.')}</p>;
  const selectable = found.filter((e) => !inList(e.employee_no));
  const allSelected = selectable.length > 0 && selectable.every((e) => picked.has(e.employee_no));
  return (
    <table className="w-full table-fixed text-left text-[11px]">
      <thead className="sticky top-0 z-[1] bg-slate-50 dark:bg-slate-800/60 text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
        <tr>
          <th className="px-2 py-1.5 w-8">
            <input
              type="checkbox"
              checked={allSelected}
              disabled={!selectable.length}
              onChange={onToggleAll}
              aria-label={t('setup.selectAll')}
            />
          </th>
          <th className="px-2 py-1.5 w-24">{t('sourcing.setup.col.employeeId')}</th>
          <th className="px-2 py-1.5 w-44">{t('sourcing.setup.col.name')}</th>
          <th className="px-2 py-1.5">{t('sourcing.setup.col.email')}</th>
          <th className="px-2 py-1.5 w-52">{t('people.department', 'Department')}</th>
          <th className="px-2 py-1.5 w-24">{t('importer.colStatus')}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
        {found.map((e) => {
          const exists = inList(e.employee_no);
          return (
            <tr
              key={e.employee_no}
              onClick={exists ? undefined : () => onToggle(e.employee_no)}
              className={exists ? 'opacity-60' : 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40'}
            >
              <td className={CELL}>
                <input
                  type="checkbox"
                  checked={picked.has(e.employee_no)}
                  disabled={exists}
                  onChange={() => onToggle(e.employee_no)}
                  onClick={(ev) => ev.stopPropagation()}
                  aria-label={e.employee_no}
                />
              </td>
              <td className={`${CELL} font-mono tabular-nums`}>{e.employee_no}</td>
              <td className={`${CELL} font-bold text-slate-800 dark:text-slate-100`} title={e.name}>{e.name}</td>
              <td className={`${CELL} text-slate-500 dark:text-slate-400`} title={e.email}>{e.email || '—'}</td>
              <td className={`${CELL} text-slate-500 dark:text-slate-400`} title={e.department}>{e.department || '—'}</td>
              <td className={`${CELL} text-slate-500 dark:text-slate-400`}>{exists ? t('people.inList', 'In list') : t('importer.statusNEW')}</td>
            </tr>
          );
        })}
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
  const toggleAll = () => {
    const selectable = (found ?? []).filter((e) => !inList(e.employee_no)).map((e) => e.employee_no);
    const allSelected = selectable.length > 0 && selectable.every((id) => picked.has(id));
    setPicked(allSelected ? new Set() : new Set(selectable));
  };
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
    <Modal
      onClose={onClose}
      width="max-w-5xl"
      icon={<CloudDownload className="w-4 h-4 text-blue-600 dark:text-blue-400" />}
      title={t('sourcing.setup.ems.title')}
      subtitle={t('sourcing.setup.ems.intro')}
      bodyClassName="flex flex-col min-h-0"
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>{t('common.cancel')}</button>
          <button type="button" onClick={() => void add()} disabled={busy || !picked.size} title={picked.size ? undefined : t('sourcing.setup.ems.pickFirst')} className={buttonClass.primary}>
            {t('sourcing.setup.ems.add', { n: picked.size, role: ROLE_LABEL[role] })}
          </button>
        </>
      }
    >
      <div className="p-5 pb-3 space-y-3 shrink-0">
        <RolePicker role={role} onChange={setRole} />
        <EmsDirectorySearch run={contactsApi.emsSearch} onResults={showResults} />
        {error && <p role="alert" className="px-3 py-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300">{error}</p>}
      </div>
      <div className="flex-1 overflow-auto px-5 pb-2">
        {found === null ? (
          <p className="py-10 text-center text-slate-500 dark:text-slate-400">{t('people.emsHint', 'Enter a department, a name or an employee number, then search.')}</p>
        ) : (
          <Results found={found} inList={inList} picked={picked} onToggle={toggle} onToggleAll={toggleAll} />
        )}
      </div>
    </Modal>
  );
};
