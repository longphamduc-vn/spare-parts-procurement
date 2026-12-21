import React, { useState } from 'react';
import { CloudDownload } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useLanguage } from '../../../context/LanguageContext';
import { personnelApi, type EmsEmployee } from '../../../services/procurementApi';
import { Modal } from '../../common/Modal';
import { buttonClass } from '../../common/Drawer';
import { EmsDirectorySearch } from '../emsDirectory/EmsDirectorySearch';
import { nodeText, placeOf, type OrgIndex } from './peopleDraft';

const MUTED = 'text-slate-500 dark:text-slate-400';

/** The search results: ticked rows are added; people in the list already cannot be ticked. */
const Results: React.FC<{
  rows: readonly EmsEmployee[];
  org: OrgIndex;
  picked: ReadonlySet<string>;
  onToggle: (no: string) => void;
  onToggleAll: () => void;
}> = ({ rows, org, picked, onToggle, onToggleAll }) => {
  const { t } = useLanguage();
  if (!rows.length) return <p className={`py-10 text-center ${MUTED}`}>{t('setup.people.ems.none')}</p>;
  const selectable = rows.filter((e) => !e.in_list);
  const allSelected = selectable.length > 0 && selectable.every((e) => picked.has(e.employee_no));
  return (
    <table className="w-full table-fixed text-left text-xs">
      <thead className="sticky top-0 z-[1] bg-slate-50 dark:bg-slate-800/60 text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
        <tr>
          <th className="w-8 py-2 pl-2">
            <input
              type="checkbox"
              checked={allSelected}
              disabled={!selectable.length}
              onChange={onToggleAll}
              aria-label={t('setup.selectAll')}
            />
          </th>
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
            <tr
              key={e.employee_no}
              onClick={e.in_list ? undefined : () => onToggle(e.employee_no)}
              className={e.in_list ? 'opacity-60' : 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40'}
            >
              <td className="py-1.5 pl-2">
                <input
                  type="checkbox"
                  checked={picked.has(e.employee_no)}
                  disabled={e.in_list}
                  onChange={() => onToggle(e.employee_no)}
                  onClick={(ev) => ev.stopPropagation()}
                  aria-label={t('setup.selectRow', { name: e.name })}
                />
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
  const toggleAll = () => {
    const selectable = (rows ?? []).filter((e) => !e.in_list).map((e) => e.employee_no);
    const allSelected = selectable.length > 0 && selectable.every((id) => picked.has(id));
    setPicked(allSelected ? new Set() : new Set(selectable));
  };
  const add = () => {
    onAdd((rows ?? []).filter((e) => picked.has(e.employee_no)));
    onClose();
  };
  return (
    <Modal
      onClose={onClose}
      width="max-w-5xl"
      icon={<CloudDownload className="w-4 h-4 text-blue-600 dark:text-blue-400" />}
      title={t('setup.people.ems.title')}
      subtitle={t('setup.people.ems.hint')}
      bodyClassName="flex flex-col min-h-0"
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>{t('common.cancel')}</button>
          <button type="button" onClick={add} disabled={!picked.size} title={picked.size ? undefined : t('setup.people.ems.pickFirst')} className={buttonClass.primary}>
            {t('setup.people.ems.add', { n: picked.size })}
          </button>
        </>
      }
    >
      <div className="px-5 py-3 shrink-0">
        <EmsDirectorySearch run={personnelApi.emsSearch} onResults={show} initial={{ department }} />
      </div>
      <div className="flex-1 overflow-auto px-5 pb-2">
        {rows === null ? <p className={`py-10 text-center ${MUTED}`}>{t('setup.people.ems.hint')}</p> : <Results rows={rows} org={org} picked={picked} onToggle={toggle} onToggleAll={toggleAll} />}
      </div>
    </Modal>
  );
};
