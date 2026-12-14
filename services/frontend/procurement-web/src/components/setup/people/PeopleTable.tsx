import React from 'react';
import { Users } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { EmptyState } from '../../common/EmptyState';
import { CodeTags } from '../../views/settings/masterUi';
import type { PersonnelMember } from '../../../types/personnel';
import { personnelRoleLabel } from '../../../utils/permissions';
import type { RowSelection } from '../organisation/useRowSelection';
import { processesOf } from './peopleModel';

interface PeopleTableProps {
  rows: readonly PersonnelMember[];
  onOpen: (person: PersonnelMember) => void;
  /** Left out for read-only users: no checkboxes. */
  selection?: RowSelection;
  emptyText: string;
}

const CHIP = 'px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold text-slate-600 dark:text-slate-300';
const MUTED = 'text-[10px] text-slate-500 dark:text-slate-400 truncate';

const PersonRow: React.FC<{ person: PersonnelMember; onOpen: (p: PersonnelMember) => void; selection?: RowSelection }> = ({ person: p, onOpen, selection }) => {
  const { t } = useLanguage();
  const checked = !!selection?.selected.has(p.id);
  return (
    <tr onClick={() => onOpen(p)} className={`cursor-pointer ${checked ? 'bg-blue-50/50 dark:bg-blue-950/20' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'}`}>
      {selection && (
        <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
          <input type="checkbox" checked={checked} onChange={() => selection.toggle(p.id)} aria-label={t('setup.selectRow', { name: p.name })} />
        </td>
      )}
      <td className="py-2 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-300">{p.employeeId}</td>
      <td className="py-2 px-3">
        <div className="font-semibold text-slate-800 dark:text-slate-100 truncate" title={p.name}>
          {p.name} {!p.isActive && <span className={CHIP}>{t('setup.people.inactive')}</span>}
        </div>
        <div className={MUTED}>{p.title || '—'}</div>
      </td>
      <td className="py-2 px-3">
        <span className={CHIP}>{t(`setup.people.role.${p.role}`, personnelRoleLabel(p.role))}</span>
      </td>
      <td className="py-2 px-3">
        <div className="text-slate-700 dark:text-slate-200 truncate" title={p.team}>
          {p.team || '—'}
        </div>
        <div className={MUTED} title={p.department}>
          {p.department || '—'}
        </div>
      </td>
      <td className="py-2 px-3">
        <CodeTags codes={processesOf(p)} max={4} empty={t('setup.people.chip.noProcess')} />
      </td>
    </tr>
  );
};

/** One person per row (number, name, role, team, processes); a click opens the person. */
export const PeopleTable: React.FC<PeopleTableProps> = ({ rows, onOpen, selection, emptyText }) => {
  const { t } = useLanguage();
  const allSelected = !!selection && rows.length > 0 && rows.every((p) => selection.selected.has(p.id));
  return (
    <div className="overflow-x-auto">
      <table className="w-full table-fixed text-left text-xs" aria-label={t('setup.people.tab')}>
        <thead className="bg-slate-50 dark:bg-slate-800/60 text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
          <tr>
            {selection && (
              <th className="w-9 px-3 py-2">
                <input type="checkbox" checked={allSelected} onChange={selection.toggleAll} aria-label={t('setup.selectAll')} />
              </th>
            )}
            <th className="py-2 px-3 w-28">{t('setup.people.col.employeeNo')}</th>
            <th className="py-2 px-3">{t('setup.people.col.name')}</th>
            <th className="py-2 px-3 w-28">{t('setup.people.col.role')}</th>
            <th className="py-2 px-3 w-64">{t('setup.people.col.team')}</th>
            <th className="py-2 px-3 w-44">{t('setup.people.col.processes')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {rows.length === 0 && (
            <EmptyState icon={Users} colSpan={selection ? 6 : 5}>
              {emptyText}
            </EmptyState>
          )}
          {rows.map((p) => (
            <PersonRow key={p.id} person={p} onOpen={onOpen} selection={selection} />
          ))}
        </tbody>
      </table>
    </div>
  );
};
