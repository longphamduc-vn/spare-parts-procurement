import React from 'react';
import { Users } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { useMasterData } from '../../../context/MasterDataContext';
import { EmptyState } from '../../common/EmptyState';
import { CodeTags } from '../../views/settings/masterUi';
import type { Translate } from '../../../i18n/translate';
import type { PartConfig } from '../../../types/masterData';
import type { PersonnelMember } from '../../../types/personnel';
import { personnelRoleLabel, roleLabel } from '../../../utils/permissions';
import type { RowSelection } from '../organisation/useRowSelection';
import { currentProcessNote, dayOf, partName, processesOf } from './peopleModel';

interface PeopleTableProps {
  rows: readonly PersonnelMember[];
  onOpen: (person: PersonnelMember) => void;
  /** Left out for read-only users: no checkboxes. */
  selection?: RowSelection;
  emptyText: string;
}

const CHIP = 'px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold text-slate-600 dark:text-slate-300';
const MAIN = 'text-slate-700 dark:text-slate-200 truncate';
const MUTED = 'text-[10px] text-slate-500 dark:text-slate-400 truncate';

/** One cell of two lines at most: a value and a muted note, each cut with its full text on hover. */
const TwoLines: React.FC<{ main: React.ReactNode; mainTitle?: string; note?: string }> = ({ main, mainTitle, note }) => (
  <td className="py-2 px-3">
    <div className={MAIN} title={mainTitle}>
      {main}
    </div>
    {note !== undefined && (
      <div className={MUTED} title={note}>
        {note || '—'}
      </div>
    )}
  </td>
);

/** App role and login of the person, the super admin said first; "—" without a login. */
function loginNote(p: PersonnelMember, t: Translate): string {
  if (!p.ssoId) return t('setup.people.noLogin');
  const role = p.isSuperAdmin ? t('users.superAdmin') : p.appRole ? roleLabel(p.appRole) : '';
  return role ? t('setup.people.loginAs', { role, login: p.ssoId }) : p.ssoId;
}

/** The person's part ("—" for none) and their EMS department, under the team. */
function partNote(p: PersonnelMember, parts: readonly PartConfig[], t: Translate): string {
  const part = partName(p, parts) || '—';
  return p.department ? t('setup.people.partDept', { part, department: p.department }) : part;
}

/** When the person was last read from EMS, else when they last signed in. */
function activityNote(p: PersonnelMember, t: Translate): string {
  if (p.emsSyncedAt) return t('setup.people.syncedOn', { date: dayOf(p.emsSyncedAt) });
  if (p.lastLoginAt) return t('setup.people.loginOn', { date: dayOf(p.lastLoginAt) });
  return '';
}

interface PersonRowProps {
  person: PersonnelMember;
  parts: readonly PartConfig[];
  onOpen: (p: PersonnelMember) => void;
  selection?: RowSelection;
}

const PersonRow: React.FC<PersonRowProps> = ({ person: p, parts, onOpen, selection }) => {
  const { t } = useLanguage();
  const checked = !!selection?.selected.has(p.id);
  const now = currentProcessNote(p);
  return (
    <tr onClick={() => onOpen(p)} className={`cursor-pointer ${checked ? 'bg-blue-50/50 dark:bg-blue-950/20' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'}`}>
      {selection && (
        <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
          <input type="checkbox" checked={checked} onChange={() => selection.toggle(p.id)} aria-label={t('setup.selectRow', { name: p.name })} />
        </td>
      )}
      <td className="py-2 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-300 truncate" title={p.employeeId}>
        {p.employeeId}
      </td>
      <td className="py-2 px-3">
        <div className="flex items-center gap-1 min-w-0">
          <span className="font-semibold text-slate-800 dark:text-slate-100 truncate" title={p.name}>
            {p.name}
          </span>
          {!p.isActive && <span className={`${CHIP} shrink-0`}>{t('setup.people.inactive')}</span>}
        </div>
        <div className={MUTED} title={p.title}>
          {p.title || '—'}
        </div>
      </td>
      <TwoLines main={p.email || '—'} mainTitle={p.email} note={p.phone ?? ''} />
      <td className="py-2 px-3">
        <span className={CHIP}>{t(`setup.people.role.${p.role}`, personnelRoleLabel(p.role))}</span>
        <div className={`${MUTED} mt-0.5`} title={loginNote(p, t)}>
          {loginNote(p, t)}
        </div>
      </td>
      <TwoLines main={p.team || '—'} mainTitle={p.team} note={partNote(p, parts, t)} />
      <td className="py-2 px-3">
        <CodeTags codes={processesOf(p)} max={3} empty={t('setup.people.chip.noProcess')} />
        {now && <div className={`${MUTED} mt-0.5`}>{t('setup.people.now', { process: now })}</div>}
      </td>
      <TwoLines main={p.source ? t(`setup.people.source.${p.source}`) : '—'} note={activityNote(p, t)} />
    </tr>
  );
};

/** One person per row, two lines at most (number, name, contact, roles, team and part, processes, source); a click opens the person. */
export const PeopleTable: React.FC<PeopleTableProps> = ({ rows, onOpen, selection, emptyText }) => {
  const { t } = useLanguage();
  const { parts } = useMasterData();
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
            <th className="py-2 px-3 w-24">{t('setup.people.col.employeeNo')}</th>
            <th className="py-2 px-3">{t('setup.people.col.name')}</th>
            <th className="py-2 px-3 w-44">{t('setup.people.col.contact')}</th>
            <th className="py-2 px-3 w-36">{t('setup.people.col.role')}</th>
            <th className="py-2 px-3 w-44">{t('setup.people.col.team')}</th>
            <th className="py-2 px-3 w-32">{t('setup.people.col.processes')}</th>
            <th className="py-2 px-3 w-28">{t('setup.people.col.source')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {rows.length === 0 && (
            <EmptyState icon={Users} colSpan={selection ? 8 : 7}>
              {emptyText}
            </EmptyState>
          )}
          {rows.map((p) => (
            <PersonRow key={p.id} person={p} parts={parts} onOpen={onOpen} selection={selection} />
          ))}
        </tbody>
      </table>
    </div>
  );
};
