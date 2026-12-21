import React, { useState } from 'react';
import { Trash2, Undo2, Users } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { personnelRoleLabel } from '../../../utils/permissions';
import { EmptyState } from '../../common/EmptyState';
import { Drawer, buttonClass, labelClass } from '../../common/Drawer';
import { GenericGroupRow, type useTableHierarchy } from '../../common/HierarchyPopover';
import { useProcessName } from '../processNames';
import { nodeText, type PersonLine, type PersonValues } from './peopleDraft';
import { DutiesCell, InfoCell, NotesCell, PlaceCell, ProcessesCell, RoleCell, dutyLabel } from './peopleCells';
import type { PeopleEditor } from './usePeopleEditor';
import type { PeopleHierarchyLevel } from './PeoplePage';

const COLUMNS = 8;

const PersonDrawer: React.FC<{ line: PersonLine; editor: PeopleEditor; canEdit: boolean; onClose: () => void }> = ({ line, editor, canEdit, onClose }) => {
  const { t } = useLanguage();
  const p = line.person;
  const error = editor.errors.get(line.key);
  const cell = { line, org: editor.org, disabled: !canEdit || line.deleted, onChange: (patch: Partial<PersonValues>) => editor.update(line.key, patch) };

  return (
    <Drawer
      open
      onClose={onClose}
      title={`${p.employeeId} · ${p.name}`}
      subtitle={[p.title, p.departmentCode].filter(Boolean).join(' · ') || undefined}
      width="max-w-lg"
      footer={
        <div className="flex items-center justify-between gap-2">
          {canEdit ? (
            line.deleted ? (
              <button type="button" onClick={() => editor.restore(line.key)} className={buttonClass.secondary}>
                <Undo2 className="w-3.5 h-3.5" /> {t('setup.org.restore')}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  editor.remove([line.key]);
                  onClose();
                }}
                className={buttonClass.danger}
              >
                <Trash2 className="w-3.5 h-3.5" /> {t('common.delete')}
              </button>
            )
          ) : (
            <span />
          )}
          <button type="button" onClick={onClose} className={buttonClass.primary}>
            Done
          </button>
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        {error && <p role="alert" className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300">{error}</p>}
        <label className="inline-flex items-center gap-2 font-medium text-slate-700 dark:text-slate-200">
          <input
            type="checkbox"
            checked={line.values.isActive}
            disabled={cell.disabled}
            onChange={(e) => cell.onChange({ isActive: e.target.checked })}
            aria-label={t('setup.people.edit.activeOf', { name: p.name })}
          />
          {t('setup.people.edit.col.active')}
        </label>
        <div>
          <span className={labelClass}>{t('setup.people.edit.col.place')}</span>
          <PlaceCell {...cell} />
        </div>
        <div>
          <span className={labelClass}>{t('setup.people.col.role')}</span>
          <RoleCell {...cell} />
        </div>
        <div>
          <span className={labelClass}>{t('setup.people.col.processes')}</span>
          <ProcessesCell {...cell} />
        </div>
        <div>
          <span className={labelClass}>{t('setup.people.edit.col.duties')}</span>
          <DutiesCell {...cell} />
        </div>
        <div>
          <span className={labelClass}>{t('setup.people.edit.col.notes')}</span>
          <NotesCell {...cell} />
        </div>
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
          <span className={labelClass}>{t('setup.people.edit.col.login')}</span>
          <InfoCell person={p} />
        </div>
      </div>
    </Drawer>
  );
};

/** Clean read-only people table; click any row to edit details in a right-hand Drawer. */
export const PeopleGrid: React.FC<{
  editor: PeopleEditor;
  canEdit: boolean;
  emptyText: string;
  hierarchy?: ReturnType<typeof useTableHierarchy<PeopleHierarchyLevel>>;
}> = ({ editor, canEdit, emptyText, hierarchy }) => {
  const { t } = useLanguage();
  const nameOf = useProcessName();
  const { rows, selection } = editor;
  const [openKey, setOpenKey] = useState<string | null>(null);
  const openLine = openKey ? rows.find((l) => l.key === openKey) ?? null : null;
  const allSelected = rows.length > 0 && rows.every((l) => selection.selected.has(l.key));
  const items = hierarchy
    ? hierarchy.buildItems(rows, (line, level) => {
        if (level === 'team') return line.values.team ? nodeText(editor.org, line.values.team) : '';
        if (level === 'part') return line.values.part ? nodeText(editor.org, line.values.part) : '';
        if (level === 'role') return t(`setup.people.role.${line.values.role}`, personnelRoleLabel(line.values.role));
        return line.values.process ? nameOf(line.values.process) : '';
      })
    : rows.map((row) => ({ kind: 'row' as const, row }));
  const colSpan = canEdit ? COLUMNS : COLUMNS - 1;
  const levelLabel = (lvl: PeopleHierarchyLevel) =>
    lvl === 'team' ? 'Team' : lvl === 'part' ? 'Part' : lvl === 'role' ? 'Role' : 'Process';

  return (
    <>
      <div className="overflow-auto max-h-[calc(100vh-260px)]">
        <table className="w-full text-left text-xs" aria-label={t('setup.people.tab')}>
          <thead className="sticky top-0 z-[2] bg-slate-50 dark:bg-slate-800 text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
            <tr>
              {canEdit && (
                <th className="w-9 pl-4 pr-1 py-2.5">
                  <input type="checkbox" checked={allSelected} onChange={selection.toggleAll} aria-label={t('setup.selectAll')} />
                </th>
              )}
              <th className="py-2.5 px-3 w-64">{t('setup.people.edit.col.person')}</th>
              <th className="py-2.5 px-3 w-56">{t('setup.people.edit.col.place')}</th>
              <th className="py-2.5 px-3 w-28">{t('setup.people.col.role')}</th>
              <th className="py-2.5 px-3 w-48">{t('setup.people.col.processes')}</th>
              <th className="py-2.5 px-3 w-40">{t('setup.people.edit.col.duties')}</th>
              <th className="py-2.5 pl-3 pr-4 min-w-[240px]">{t('setup.people.edit.col.login')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows.length === 0 ? (
              <EmptyState icon={Users} colSpan={colSpan}>{emptyText}</EmptyState>
            ) : (
              items.map((item) => {
                if (item.kind === 'group') {
                  return (
                    <GenericGroupRow
                      key={item.node.key}
                      node={item.node}
                      collapsed={item.collapsed}
                      colSpan={colSpan}
                      labelOf={levelLabel}
                      onToggle={hierarchy!.toggleGroup}
                    />
                  );
                }
                const line = item.row;
                const p = line.person;
                const error = editor.errors.get(line.key);
                const teamLabel = line.values.team ? nodeText(editor.org, line.values.team) : '';
                const partLabel = line.values.part ? nodeText(editor.org, line.values.part) : '';
                const tint = line.deleted
                  ? 'opacity-50 line-through'
                  : line.changed
                    ? 'bg-blue-50/60 dark:bg-blue-950/30'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40';
                return (
                  <tr key={line.key} onClick={() => setOpenKey(line.key)} className={`cursor-pointer transition-colors ${tint}`}>
                    {canEdit && (
                      <td className="py-2.5 pl-4 pr-1" onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" checked={selection.selected.has(line.key)} onChange={() => selection.toggle(line.key)} aria-label={t('setup.selectRow', { name: p.name })} />
                      </td>
                    )}
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">{p.employeeId}</span>
                        <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">{p.name}</span>
                        {!line.values.isActive && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-medium text-slate-500 dark:text-slate-400 shrink-0">Inactive</span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{[p.title, p.departmentCode].filter(Boolean).join(' · ') || '—'}</div>
                      {error && <p role="alert" className="mt-1 text-[11px] text-rose-600 dark:text-rose-300">{error}</p>}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-slate-700 dark:text-slate-200 truncate" title={teamLabel || undefined}>{teamLabel || '—'}</div>
                      {partLabel && <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate" title={partLabel}>{partLabel}</div>}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className="font-medium text-slate-800 dark:text-slate-100">
                        {t(`setup.people.role.${line.values.role}`, personnelRoleLabel(line.values.role))}
                      </span>
                      {line.values.isLead && (
                        <span className="ml-1.5 px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[10px] font-semibold">
                          Lead
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      {line.values.processes.length ? (
                        <div className="flex flex-wrap gap-1">
                          {line.values.processes.map((code) => (
                            <span
                              key={code}
                              className={`px-1.5 py-0.5 rounded text-[11px] font-medium ${
                                code === line.values.process && line.values.processes.length > 1
                                  ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                                  : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {nameOf(code)}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      {line.values.duties.length ? (
                        <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap" title={line.values.duties.map((d) => dutyLabel(d, t)).join(', ')}>
                          {line.values.duties.length} task{line.values.duties.length > 1 ? 's' : ''}
                        </span>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-2.5 pl-3 pr-4">
                      <InfoCell person={p} />
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {openLine && <PersonDrawer line={openLine} editor={editor} canEdit={canEdit} onClose={() => setOpenKey(null)} />}
    </>
  );
};
