import React, { useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useLanguage } from '../../../context/LanguageContext';
import { ApiError, type EmsEmployee, type EmsEmployeeSearch } from '../../../services/procurementApi';
import { buttonClass, inputClass, labelClass } from '../../common/Drawer';

export interface EmsDirectorySearchProps {
  /** The search endpoint of the screen (People and Contacts each check their own right). */
  run: (token: string, search: EmsEmployeeSearch) => Promise<{ employees: EmsEmployee[] }>;
  onResults: (employees: EmsEmployee[]) => void;
  initial?: EmsEmployeeSearch;
}

const describe = (err: unknown) => (err instanceof ApiError ? `${err.detail} (${err.code})` : err instanceof Error ? err.message : String(err));

const Field: React.FC<{ id: string; label: string; className?: string; mono?: boolean; value: string; onChange: (v: string) => void }> = ({ id, label, className, mono, value, onChange }) => (
  <div className={className}>
    <label className={labelClass} htmlFor={id}>{label}</label>
    <input id={id} className={mono ? `${inputClass} font-mono` : inputClass} value={value} onChange={(e) => onChange(e.target.value)} />
  </div>
);

/** The EMS employee directory search (department, name, employee no.) of the Add from EMS dialogs. */
export const EmsDirectorySearch: React.FC<EmsDirectorySearchProps> = ({ run, onResults, initial }) => {
  const { t } = useLanguage();
  const { getToken } = useAuth();
  const [search, setSearch] = useState<EmsEmployeeSearch>(initial ?? {});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = getToken();
    if (!token) return setError(t('setup.emsSearch.signedOut'));
    setBusy(true);
    setError(null);
    try {
      onResults((await run(token, search)).employees);
    } catch (err) {
      setError(describe(err));
    } finally {
      setBusy(false);
    }
  };
  const field = (key: keyof EmsEmployeeSearch) => ({ value: search[key] ?? '', onChange: (v: string) => setSearch({ ...search, [key]: v }) });

  return (
    <>
      <form onSubmit={(e) => void submit(e)} className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 items-end">
        <Field id="ems-dept" className="sm:col-span-2" label={t('people.department', 'Department')} {...field('department')} />
        <Field id="ems-name" label={t('people.name', 'Name')} {...field('employee_name')} />
        <Field id="ems-no" mono label={t('people.employeeNo', 'Employee no.')} {...field('employee_no')} />
        <button type="submit" disabled={busy} className={`${buttonClass.primary} justify-center`}>
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
          {t('common.searchEms')}
        </button>
      </form>
      {error && (
        <div role="alert" className="mt-2 px-3 py-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}
    </>
  );
};
