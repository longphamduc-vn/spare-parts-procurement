import React, { useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useLanguage } from '../../../context/LanguageContext';
import { departmentsApi, type EmsDepartment } from '../../../services/masterApi';
import { ApiError } from '../../../services/procurementApi';
import { buttonClass, inputClass, labelClass } from '../../common/Drawer';
import { childLevel, type DraftNode, type EmsPick } from './orgDraft';

const describe = (err: unknown) => (err instanceof ApiError ? `${err.detail} (${err.code})` : err instanceof Error ? err.message : String(err));
/** EMS searches need 3 characters of a code or a name (`%` is a wildcard). */
const MIN_CHARS = 3;
const enough = (v: string) => v.replace(/%/g, '').trim().length >= MIN_CHARS;

/** The EMS department search: by code and/or name; one search can take up to a minute. */
function useDepartmentSearch() {
  const { getToken } = useAuth();
  const { t } = useLanguage();
  const [found, setFound] = useState<EmsDepartment[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (name: string, code: string) => {
    const token = getToken();
    if (!token) return setError(t('setup.emsSearch.signedOut'));
    if (!enough(name) && !enough(code)) return setError(t('setup.org.ems.criteria'));
    setBusy(true);
    setError(null);
    try {
      setFound((await departmentsApi.search(token, { department: name.trim(), departmentCode: code.trim() })).departments);
    } catch (err) {
      setError(describe(err));
    } finally {
      setBusy(false);
    }
  };
  return { found, busy, error, run };
}

const Results: React.FC<{ found: EmsDepartment[]; known: ReadonlySet<string>; picked: ReadonlySet<string>; onToggle: (code: string) => void }> = ({ found, known, picked, onToggle }) => {
  const { t } = useLanguage();
  if (!found.length) return <p className="py-10 text-center text-slate-500 dark:text-slate-400">{t('setup.org.ems.none')}</p>;
  return (
    <table className="w-full table-fixed text-left text-xs">
      <thead className="text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
        <tr>
          <th className="py-2 w-10" />
          <th className="py-2 w-28">{t('setup.org.col.code')}</th>
          <th className="py-2">{t('setup.org.col.name')}</th>
          <th className="py-2 w-64">{t('setup.org.ems.budgetDept')}</th>
          <th className="py-2 w-20">{t('setup.org.col.active')}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
        {found.map((d) => {
          const inTree = known.has(d.department_code);
          return (
            <tr key={d.department_code} className={inTree ? 'text-slate-500 dark:text-slate-400' : ''}>
              <td className="py-1.5">
                <input
                  type="checkbox"
                  checked={picked.has(d.department_code)}
                  disabled={inTree}
                  onChange={() => onToggle(d.department_code)}
                  aria-label={t('setup.org.ems.pick', { code: d.department_code })}
                  title={inTree ? t('setup.org.ems.inTree') : undefined}
                />
              </td>
              <td className="py-1.5 font-mono tabular-nums">{d.department_code}</td>
              <td className="py-1.5 truncate" title={d.name}>
                {d.name}
                {inTree && <span className="ml-2 text-[10px]">({t('setup.org.ems.inTree')})</span>}
              </td>
              <td className="py-1.5 truncate" title={d.budget_name}>
                <span className="font-mono tabular-nums">{d.budget_code}</span> {d.budget_name}
              </td>
              <td className="py-1.5">{d.enabled_flag === 'N' ? t('setup.org.ems.disabled') : 'Y'}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
};

/** Name and code fields, then the search button. */
const SearchForm: React.FC<{ busy: boolean; onSearch: (name: string, code: string) => void }> = ({ busy, onSearch }) => {
  const { t } = useLanguage();
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSearch(name, code);
      }}
      className="p-5 pb-3 grid grid-cols-2 sm:grid-cols-5 gap-2.5 items-end"
    >
      <div className="sm:col-span-2">
        <label className={labelClass} htmlFor="org-ems-name">{t('setup.org.col.name')}</label>
        <input id="org-ems-name" className={inputClass} value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="sm:col-span-2">
        <label className={labelClass} htmlFor="org-ems-code">{t('setup.org.col.code')}</label>
        <input id="org-ems-code" className={`${inputClass} font-mono`} value={code} onChange={(e) => setCode(e.target.value)} />
      </div>
      <button type="submit" disabled={busy} className={`${buttonClass.primary} justify-center`}>
        {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />} {t('common.searchEms')}
      </button>
    </form>
  );
};

/**
 * Add from EMS below one node: search the EMS department list, tick the departments, and they join
 * the tree one level down as unsaved changes. Under a team, a department whose budget department
 * is another ticked one goes below it as a unit, as EMS links them.
 */
export const OrgEmsModal: React.FC<{ parent: DraftNode; known: ReadonlySet<string>; onAdd: (picks: EmsPick[]) => void; onClose: () => void }> = ({
  parent, known, onAdd, onClose,
}) => {
  const { t } = useLanguage();
  const search = useDepartmentSearch();
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const level = childLevel(parent.level);
  const toggle = (c: string) => setPicked((s) => (s.has(c) ? new Set([...s].filter((x) => x !== c)) : new Set([...s, c])));
  const add = () => {
    onAdd((search.found ?? []).filter((d) => picked.has(d.department_code)).map((d) => ({ code: d.department_code, budgetCode: d.budget_code })));
    onClose();
  };
  const title = t('setup.org.ems.title', { level: t(`setup.org.level.${level ?? 'UNIT'}`), code: parent.code });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fadeIn">
      <div role="dialog" aria-label={title} className="bg-surface dark:bg-slate-900 rounded-2xl max-w-4xl w-full max-h-[92vh] flex flex-col border border-slate-200 dark:border-slate-800 shadow-2xl text-xs">
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">{title}</h2>
          <button type="button" onClick={onClose} className={buttonClass.ghost} aria-label={t('common.close')}>
            <X className="w-4 h-4" />
          </button>
        </div>
        <SearchForm busy={search.busy} onSearch={(name, code) => void search.run(name, code)} />
        {search.error && <p role="alert" className="mx-5 mb-2 px-3 py-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300">{search.error}</p>}
        <div className="flex-1 overflow-auto px-5">
          {search.busy ? (
            <p className="py-10 text-center text-slate-500 dark:text-slate-400">{t('setup.org.ems.searching')}</p>
          ) : search.found === null ? (
            <p className="py-10 text-center text-slate-500 dark:text-slate-400">{t('setup.org.ems.hint')}</p>
          ) : (
            <Results found={search.found} known={known} picked={picked} onToggle={toggle} />
          )}
        </div>
        <div className="flex justify-end gap-2 p-4 border-t border-slate-200 dark:border-slate-800">
          <button type="button" onClick={onClose} className={buttonClass.secondary}>{t('common.cancel')}</button>
          <button type="button" onClick={add} disabled={!picked.size} title={picked.size ? undefined : t('setup.org.ems.pickFirst')} className={buttonClass.primary}>
            {t('setup.org.ems.add', { n: picked.size })}
          </button>
        </div>
      </div>
    </div>
  );
};
