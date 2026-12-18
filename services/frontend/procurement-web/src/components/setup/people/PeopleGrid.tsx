import React from 'react';
import { Trash2, Undo2, Users } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { EmptyState } from '../../common/EmptyState';
import { buttonClass } from '../../common/Drawer';
import type { PersonLine, PersonValues } from './peopleDraft';
import { DutiesCell, InfoCell, NotesCell, PersonCell, PlaceCell, ProcessesCell, RoleCell } from './peopleCells';
import type { PeopleEditor } from './usePeopleEditor';

const COLUMNS = 9;

interface RowProps {
  line: PersonLine;
  editor: PeopleEditor;
  canEdit: boolean;
}

const RowAction: React.FC<RowProps> = ({ line, editor }) => {
  const { t } = useLanguage();
  if (line.deleted) {
    return (
      <button type="button" onClick={() => editor.restore(line.key)} className={buttonClass.ghost} title={t('setup.org.restore')} aria-label={t('setup.org.restore')}>
        <Undo2 className="w-3.5 h-3.5" />
      </button>
    );
  }
  return (
    <button type="button" onClick={() => editor.remove([line.key])} className={`${buttonClass.ghost} hover:!text-rose-600`} title={t('common.delete')} aria-label={t('setup.people.edit.deleteOf', { name: line.person.name })}>
      <Trash2 className="w-3.5 h-3.5" />
    </button>
  );
};

const PersonRow: React.FC<RowProps> = (props) => {
  const { t } = useLanguage();
  const { line, editor, canEdit } = props;
  const checked = editor.selection.selected.has(line.key);
  const error = editor.errors.get(line.key);
  const cell = { line, org: editor.org, disabled: !canEdit || line.deleted, onChange: (patch: Partial<PersonValues>) => editor.update(line.key, patch) };
  const tint = line.deleted ? 'opacity-50 line-through' : line.changed ? 'bg-blue-50/60 dark:bg-blue-950/30' : '';
  // The frozen cell needs a solid fill, or the cells scrolling under it show through.
  const frozenFill = line.changed ? 'bg-blue-50 dark:bg-blue-950' : 'bg-surface dark:bg-slate-900';
  return (
    <tr className={`align-top ${tint}`}>
      {canEdit && (
        <td className="py-1.5 pl-3 pr-1">
          <input type="checkbox" checked={checked} onChange={() => editor.selection.toggle(line.key)} aria-label={t('setup.selectRow', { name: line.person.name })} />
        </td>
      )}
      <td className={`py-1.5 px-2 sticky left-0 z-[1] border-r border-slate-100 dark:border-slate-800 ${frozenFill}`}>
        <PersonCell {...cell} />
        {error && <p role="alert" className="mt-1 text-[11px] text-rose-600 dark:text-rose-300">{error}</p>}
      </td>
      <td className="py-1.5 px-2"><PlaceCell {...cell} /></td>
      <td className="py-1.5 px-2"><RoleCell {...cell} /></td>
      <td className="py-1.5 px-2"><ProcessesCell {...cell} /></td>
      <td className="py-1.5 px-2"><DutiesCell {...cell} /></td>
      <td className="py-1.5 px-2"><NotesCell {...cell} /></td>
      <td className="py-1.5 px-2"><InfoCell person={line.person} /></td>
      <td className="py-1.5 px-2 text-right">{canEdit && <RowAction {...props} />}</td>
    </tr>
  );
};

/** One person per row; team, part, role, processes, active and notes edited in place. */
export const PeopleGrid: React.FC<{ editor: PeopleEditor; canEdit: boolean; emptyText: string }> = ({ editor, canEdit, emptyText }) => {
  const { t } = useLanguage();
  const { rows, selection } = editor;
  const allSelected = rows.length > 0 && rows.every((l) => selection.selected.has(l.key));
  return (
    <div className="overflow-auto max-h-[calc(100vh-260px)]">
      <table className="w-full min-w-[1640px] table-fixed text-left text-xs" aria-label={t('setup.people.tab')}>
        <thead className="sticky top-0 z-[2] bg-slate-50 dark:bg-slate-800 text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
          <tr>
            {canEdit && (
              <th className="w-8 pl-3 pr-1 py-2">
                <input type="checkbox" checked={allSelected} onChange={selection.toggleAll} aria-label={t('setup.selectAll')} />
              </th>
            )}
            <th className="py-2 px-2 w-72 sticky left-0 z-[3] bg-slate-50 dark:bg-slate-800 border-r border-slate-100 dark:border-slate-800">{t('setup.people.edit.col.person')}</th>
            <th className="py-2 px-2 w-48">{t('setup.people.edit.col.place')}</th>
            <th className="py-2 px-2 w-28">{t('setup.people.col.role')}</th>
            <th className="py-2 px-2 w-56">{t('setup.people.col.processes')}</th>
            <th className="py-2 px-2 w-80">{t('setup.people.edit.col.duties')}</th>
            <th className="py-2 px-2 w-40">{t('setup.people.edit.col.notes')}</th>
            <th className="py-2 px-2 w-64">{t('setup.people.edit.col.login')}</th>
            <th className="py-2 px-2 w-12" aria-label={t('setup.org.col.actions')} />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {rows.length === 0 ? (
            <EmptyState icon={Users} colSpan={canEdit ? COLUMNS : COLUMNS - 1}>{emptyText}</EmptyState>
          ) : (
            rows.map((line) => <PersonRow key={line.key} line={line} editor={editor} canEdit={canEdit} />)
          )}
        </tbody>
      </table>
    </div>
  );
};
