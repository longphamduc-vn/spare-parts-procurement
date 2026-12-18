import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useLanguage } from '../../../context/LanguageContext';
import { personnelApi, type EmsEmployee } from '../../../services/procurementApi';
import { buttonClass } from '../../common/Drawer';
import { EmsDirectorySearch } from '../emsDirectory/EmsDirectorySearch';
import { nodeText, placeOf, type OrgIndex } from './peopleDraft';

const MUTED = 'text-slate-500 dark:text-slate-400';

/** The search results: ticked rows are added; people in the list already cannot be ticked. */
const Results: React.FC<{ rows: readonly EmsEmployee[]; org: OrgIndex; picked: ReadonlySet<string>; onToggle: (no: string) => void }> = ({ rows, org, picked, onToggle }) => {
  const { t } = useLanguage();
  if (!rows.length) return <p className={`py-10 text-center ${MUTED}`}>{t('setup.people.ems.none')}</p>;
  return (
    <table className="w-full table-fixed text-left text-xs">
      <thead className="text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
        <tr>
          <th className="w-8 py-2" />
          <th className="py-2 px-2 w-56">{t('setup.people.edit.col.person')}</th>
          <th className="py-2 px-2">{t('setup.people.col.department')}</th>
          <th className="py-2 px-2 w-72">{t('setup.people.edit.col.place')}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
        {rows.map((e) => {
          const place = placeOf(org, e.department_code);
          const placeText = place.team ? [nodeText(org, place.team), place.part && nodeText(org, place.part)].filter(Boolean).join(' › ') : t('setup.people.ems.noPlace');
          return (
            <tr key={e.employee_no} className={e.in_list ? 'opacity-60' : ''}>
              <td className="py-1.5">
                <input type="checkbox" checked={picked.has(e.employee_no)} disabled={e.in_list} onChange={() => onToggle(e.employee_no)} aria-label={t('setup.selectRow', { name: e.name })} />
              </td>
              <td className="py-1.5 px-2">
                <div className="truncate"><span className="font-mono tabular-nums">{e.employee_no}</span> <span className="font-semibold">{e.name}</span></div>
                <div className={`truncate text-[10px] ${MUTED}`}>{e.in_list ? t('setup.people.ems.inList') : e.title || '—'}</div>
              </td>
              <td className="py-1.5 px-2 truncate" title={e.department}>
                {e.department || '—'} <span className={`font-mono ${MUTED}`}>{e.department_code}</span>
              </td>
              <td className="py-1.5 px-2 truncate font-mono" title={placeText}>{placeText}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
};

/**
 * Add from EMS: search the EMS employee directory; ticked people join the list as unsaved rows,
 * placed in the team and part of their EMS department when the organisation has it.
 */
export const PeopleEmsModal: React.FC<{ org: OrgIndex; onAdd: (employees: EmsEmployee[]) => void; onClose: () => void }> = ({ org, onAdd, onClose }) => {
  const { t } = useLanguage();
  const { session } = useAuth();
  const [rows, setRows] = useState<EmsEmployee[] | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const department = session?.user.department_name ?? '';
  const show = (found: EmsEmployee[]) => {
    setRows(found);
    setPicked(new Set(found.filter((e) => !e.in_list).map((e) => e.employee_no)));
  };
  const toggle = (no: string) => setPicked((p) => (p.has(no) ? new Set([...p].filter((x) => x !== no)) : new Set([...p, no])));
  const add = () => {
    onAdd((rows ?? []).filter((e) => picked.has(e.employee_no)));
    onClose();
  };
  const title = t('setup.people.ems.title');
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fadeIn">
      <div role="dialog" aria-label={title} className="bg-surface dark:bg-slate-900 rounded-2xl max-w-5xl w-full max-h-[92vh] flex flex-col border border-slate-200 dark:border-slate-800 shadow-2xl text-xs">
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">{title}</h2>
          <button type="button" onClick={onClose} className={buttonClass.ghost} aria-label={t('common.close')}>
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="px-5 py-3">
          <EmsDirectorySearch run={personnelApi.emsSearch} onResults={show} initial={{ department }} />
        </div>
        <div className="flex-1 overflow-auto px-5">
          {rows === null ? <p className={`py-10 text-center ${MUTED}`}>{t('setup.people.ems.hint')}</p> : <Results rows={rows} org={org} picked={picked} onToggle={toggle} />}
        </div>
        <div className="flex justify-end items-center gap-2 p-4 border-t border-slate-200 dark:border-slate-800">
          <button type="button" onClick={onClose} className={buttonClass.secondary}>{t('common.cancel')}</button>
          <button type="button" onClick={add} disabled={!picked.size} title={picked.size ? undefined : t('setup.people.ems.pickFirst')} className={buttonClass.primary}>
            {t('setup.people.ems.add', { n: picked.size })}
          </button>
        </div>
      </div>
    </div>
  );
};
