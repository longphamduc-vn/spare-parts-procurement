import React, { useMemo, useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useMasterData } from '../../../context/MasterDataContext';
import { departmentsApi } from '../../../services/masterApi';
import { ApiError } from '../../../services/procurementApi';
import { buttonClass, inputClass, labelClass } from '../../common/Drawer';
import { childLevel, treeLines, type DraftNode, type EmsRow } from './orgDraft';
import { classifyFound, parentOf, type PickRow } from './emsRows';
import { OrgEmsResults } from './OrgEmsResults';

const describe = (err: unknown) => (err instanceof ApiError ? `${err.detail} (${err.code})` : err instanceof Error ? err.message : String(err));
/** EMS searches need 3 characters of a code or a name (`%` is a wildcard). */
const MIN_CHARS = 3;
const enough = (v: string) => v.replace(/%/g, '').trim().length >= MIN_CHARS;

/** The EMS department search: by code and/or name; one search can take up to a minute. */
function useDepartmentSearch(inTree: ReadonlySet<string>) {
  const { getToken } = useAuth();
  const { t } = useLanguage();
  const { processes } = useMasterData();
  const [rows, setRows] = useState<PickRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (name: string, code: string) => {
    const token = getToken();
    if (!token) return setError(t('setup.emsSearch.signedOut'));
    if (!enough(name) && !enough(code)) return setError(t('setup.org.ems.criteria'));
    setBusy(true);
    setError(null);
    try {
      const found = (await departmentsApi.search(token, { department: name.trim(), departmentCode: code.trim() })).departments;
      setRows(classifyFound(found, processes.map((p) => p.code), inTree));
    } catch (err) {
      setError(describe(err));
    } finally {
      setBusy(false);
    }
  };
  const change = (code: string, patch: Partial<PickRow>) => setRows((rs) => rs && rs.map((x) => (x.code === code ? { ...x, ...patch } : x)));
  return { rows, busy, error, run, change, clearError: () => setError(null) };
}

/** Name and code fields, then the search button; typing clears the last error. */
const SearchForm: React.FC<{ busy: boolean; onSearch: (name: string, code: string) => void; onEdit: () => void }> = ({ busy, onSearch, onEdit }) => {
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
        <input id="org-ems-name" className={inputClass} value={name} onChange={(e) => {
            setName(e.target.value);
            onEdit();
          }} />
      </div>
      <div className="sm:col-span-2">
        <label className={labelClass} htmlFor="org-ems-code">{t('setup.org.col.code')}</label>
        <input id="org-ems-code" className={`${inputClass} font-mono`} value={code} onChange={(e) => {
            setCode(e.target.value);
            onEdit();
          }} />
      </div>
      <button type="submit" disabled={busy} className={`${buttonClass.primary} justify-center`}>
        {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />} {t('common.searchEms')}
      </button>
    </form>
  );
};

/** The default parent: rows that found none go below it when they sit one level down. */
const PlacePicker: React.FC<{ nodes: ReadonlyMap<string, DraftNode>; value: string; onChange: (key: string) => void }> = ({ nodes, value, onChange }) => {
  const { t } = useLanguage();
  const places = treeLines(nodes, new Set(), '').map((l) => l.node).filter((n) => childLevel(n.level) && n.code);
  return (
    <label className="flex items-center gap-2 mr-auto text-slate-600 dark:text-slate-300">
      {t('setup.org.ems.place')}
      <select value={value} onChange={(e) => onChange(e.target.value)} className={`${inputClass} !w-64`}>
        <option value="">{t('setup.org.ems.placeTop')}</option>
        {places.map((n) => (
          <option key={n.key} value={n.key}>
            {t('setup.org.ems.placeBelow', { level: t(`setup.org.level.${childLevel(n.level) ?? 'UNIT'}`), parent: `${t(`setup.org.level.${n.level}`)} ${n.code}` })}
          </option>
        ))}
      </select>
    </label>
  );
};

/**
 * Add from EMS: search the EMS department list; the results come sorted into levels as the old
 * Organisation did (team by name, part as a budget department, units below their budget part).
 * Level and parent stay editable; rows with no parent take the default one when it fits. Ticked
 * rows join the tree as unsaved changes.
 */
export const OrgEmsModal: React.FC<{
  nodes: ReadonlyMap<string, DraftNode>;
  /** The node the search was opened on (the default parent); null: the toolbar. */
  initialParent: string | null;
  onAdd: (rows: EmsRow[]) => void;
  onClose: () => void;
}> = ({ nodes, initialParent, onAdd, onClose }) => {
  const { t } = useLanguage();
  const inTree = useMemo(() => new Set([...nodes.values()].map((n) => n.code)), [nodes]);
  const search = useDepartmentSearch(inTree);
  const [place, setPlace] = useState(initialParent ?? '');
  const fallback = place ? nodes.get(place) : undefined;
  const picked = (search.rows ?? []).filter((r) => r.selected);
  const withParents = picked.map((r) => ({ ...r, parentCode: parentOf(r, fallback) }));
  const missing = withParents.filter((r) => r.level !== 'PLANT' && !r.parentCode).length;
  const add = () => {
    onAdd(withParents.map(({ code, name, level, parentCode, processes }) => ({ code, name, level, parentCode, processes })));
    onClose();
  };
  const title = t('setup.org.ems.title');
  const why = !picked.length ? t('setup.org.ems.pickFirst') : missing ? t('setup.org.ems.parentsMissing', { n: missing }) : undefined;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fadeIn">
      <div role="dialog" aria-label={title} className="bg-surface dark:bg-slate-900 rounded-2xl max-w-6xl w-full max-h-[92vh] flex flex-col border border-slate-200 dark:border-slate-800 shadow-2xl text-xs">
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">{title}</h2>
          <button type="button" onClick={onClose} className={buttonClass.ghost} aria-label={t('common.close')}>
            <X className="w-4 h-4" />
          </button>
        </div>
        <SearchForm busy={search.busy} onSearch={(name, code) => void search.run(name, code)} onEdit={search.clearError} />
        {search.error && <p role="alert" className="mx-5 mb-2 px-3 py-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300">{search.error}</p>}
        <div className="flex-1 overflow-auto px-5">
          {search.busy ? (
            <p className="py-10 text-center text-slate-500 dark:text-slate-400">{t('setup.org.ems.searching')}</p>
          ) : search.rows === null ? (
            <p className="py-10 text-center text-slate-500 dark:text-slate-400">{t('setup.org.ems.hint')}</p>
          ) : (
            <OrgEmsResults rows={search.rows} nodes={nodes} fallback={fallback} onChange={search.change} />
          )}
        </div>
        <div className="flex justify-end items-center gap-2 p-4 border-t border-slate-200 dark:border-slate-800">
          <PlacePicker nodes={nodes} value={place} onChange={setPlace} />
          <button type="button" onClick={onClose} className={buttonClass.secondary}>{t('common.cancel')}</button>
          <button type="button" onClick={add} disabled={!!why} title={why} className={buttonClass.primary}>
            {t('setup.org.ems.add', { n: picked.length })}
          </button>
        </div>
      </div>
    </div>
  );
};
