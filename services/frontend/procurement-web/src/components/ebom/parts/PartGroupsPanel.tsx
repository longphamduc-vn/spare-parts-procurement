import React, { useState } from 'react';
import { Combine, Edit3, Tags, Trash2 } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import type { PartGroup, PartsChanges } from '../../../types/ebom';
import { Drawer, buttonClass, inputClass, labelClass } from '../../common/Drawer';
import { EmptyState } from '../../common/EmptyState';
import { FilterBar } from '../../common/FilterBar';
import { FindInput } from '../../common/FindInput';
import { Panel } from '../../common/Panel';
import { CodeTags } from '../../setup/masterUi';
import { MUTED, NUM, ProcessSelect, TABLE, TBODY, TD, TH, THEAD, shortTime } from '../ebomUi';

/** A save asked for by a panel; the Parts tab runs it through the save dialog. */
export interface SaveRequest {
  title: string;
  changes: Partial<PartsChanges>;
  summary?: React.ReactNode;
}

export type GroupEdit = { kind: 'new' } | { kind: 'edit'; group: PartGroup } | { kind: 'merge'; group: PartGroup };

const COLUMNS = [['name', 'w-56'], ['codes', 'w-72'], ['targets', 'w-20 text-right'], ['types', 'w-24 text-right'], ['updated', 'w-44'], ['actions', 'w-28']] as const;

/** The save of a new group, a renamed one, or a group merged into another (its codes move, it goes). */
export function groupEditChanges(edit: GroupEdit, name: string, note: string, into: PartGroup | undefined): Partial<PartsChanges> {
  if (edit.kind === 'new') return { part_groups: [{ id: null, name: name.trim(), note: note.trim(), updated_at: null }] };
  if (edit.kind === 'edit') return { part_groups: [{ id: edit.group.id, name: name.trim(), note: note.trim(), updated_at: edit.group.updated_at }] };
  return {
    item_parts: edit.group.codes.map((c) => ({ item: c.item, group: into?.name ?? '', updated_at: c.updated_at })),
    part_group_deletes: [edit.group.id],
  };
}

/** Create or rename a part group, or merge it into another. */
const GroupDrawer: React.FC<{ edit: GroupEdit; groups: readonly PartGroup[]; onSave: (r: SaveRequest) => void; onClose: () => void }> = ({ edit, groups, onSave, onClose }) => {
  const { t } = useLanguage();
  const start = edit.kind === 'new' ? undefined : edit.group;
  const [name, setName] = useState(start?.name ?? '');
  const [note, setNote] = useState(start?.note ?? '');
  const [intoId, setIntoId] = useState(0);
  const merging = edit.kind === 'merge';
  const into = groups.find((g) => g.id === intoId);
  const taken = groups.some((g) => g.id !== start?.id && g.name.toLowerCase() === name.trim().toLowerCase());
  const ok = merging ? !!into : !!name.trim() && !taken;
  const title = t(`ebomParts.groups.${edit.kind}Title`, { name: start?.name ?? '' });
  const save = () => onSave({ title, changes: groupEditChanges(edit, name, note, into),
    summary: merging ? <p>{t('ebomParts.groups.mergeSummary', { from: start?.name ?? '', into: into?.name ?? '', n: start?.codes.length ?? 0 })}</p> : undefined });
  const footer = (
    <div className="flex justify-end gap-2">
      <button type="button" onClick={onClose} className={buttonClass.secondary}>{t('common.cancel')}</button>
      <button type="button" onClick={save} disabled={!ok} className={buttonClass.primary}>{t('ebomParts.groups.next')}</button>
    </div>
  );
  return (
    <Drawer open onClose={onClose} title={title} footer={footer}>
      <div className="space-y-4 text-xs">
        {merging ? (
          <label className="block">
            <span className={labelClass}>{t('ebomParts.groups.mergeInto')}</span>
            <select value={intoId} onChange={(e) => setIntoId(Number(e.target.value))} className={inputClass}>
              <option value={0} disabled>{t('ebomParts.groups.pick')}</option>
              {groups.filter((g) => g.id !== start?.id).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          </label>
        ) : (
          <>
            <label className="block"><span className={labelClass}>{t('ebomParts.groups.name')}</span><input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} className={inputClass} /></label>
            {taken && <p className="text-rose-600 dark:text-rose-400">{t('ebomParts.groups.taken')}</p>}
            <label className="block"><span className={labelClass}>{t('ebomParts.groups.note')}</span><input value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} className={inputClass} /></label>
          </>
        )}
      </div>
    </Drawer>
  );
};

const GroupRow: React.FC<{ group: PartGroup; canEdit: boolean; onEdit: (e: GroupEdit) => void; onDelete: (g: PartGroup) => void }> = ({ group: g, canEdit, onEdit, onDelete }) => {
  const { t } = useLanguage();
  const used = g.codes.length > 0 || g.required_types > 0;
  return (
    <tr className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
      <td className={TD}><div className="font-semibold truncate" title={g.name}>{g.name}</div><div className={`truncate ${MUTED}`} title={g.note}>{g.note || '—'}</div></td>
      <td className={TD}><CodeTags codes={g.codes.map((c) => c.item)} max={5} /></td>
      <td className={`${TD} ${NUM}`}>{g.targets}</td>
      <td className={`${TD} ${NUM}`}>{g.required_types}</td>
      <td className={`${TD} ${MUTED}`}><div className="font-mono tabular-nums">{shortTime(g.updated_at)}</div><div className="truncate">{g.updated_by}</div></td>
      <td className={TD}>
        {canEdit && (
          <div className="flex gap-0.5">
            <button type="button" onClick={() => onEdit({ kind: 'edit', group: g })} className={buttonClass.ghost} aria-label={t('ebomParts.groups.edit', { name: g.name })} title={t('ebomParts.groups.edit', { name: g.name })}><Edit3 className="w-3.5 h-3.5" /></button>
            <button type="button" onClick={() => onEdit({ kind: 'merge', group: g })} className={buttonClass.ghost} aria-label={t('ebomParts.groups.merge', { name: g.name })} title={t('ebomParts.groups.merge', { name: g.name })}><Combine className="w-3.5 h-3.5" /></button>
            <button type="button" onClick={() => onDelete(g)} disabled={used} className={buttonClass.ghost} aria-label={t('ebomParts.groups.delete', { name: g.name })}
              title={used ? t('ebomParts.groups.inUse', { codes: g.codes.length, types: g.required_types }) : t('ebomParts.groups.delete', { name: g.name })}><Trash2 className="w-3.5 h-3.5" /></button>
          </div>
        )}
      </td>
    </tr>
  );
};

/** Part groups: what each code is (Diaphragm Lower, Fiber Sensor), with the codes and targets using it. */
export const PartGroupsPanel: React.FC<{ process: string; onProcess: (code: string) => void; groups: readonly PartGroup[] | null; loading: boolean; canEdit: boolean; edit: GroupEdit | null; onEdit: (e: GroupEdit | null) => void; onSave: (r: SaveRequest) => void }> = ({ process, onProcess, groups, loading, canEdit, edit, onEdit, onSave }) => {
  const { t } = useLanguage();
  const [find, setFind] = useState('');
  const list = groups ?? [];
  const q = find.trim().toLowerCase();
  const rows = list.filter((g) => !q || g.name.toLowerCase().includes(q) || g.codes.some((c) => c.item.toLowerCase().includes(q)));
  const remove = (g: PartGroup) => onSave({ title: t('ebomParts.groups.deleteTitle', { name: g.name }), changes: { part_group_deletes: [g.id] } });
  const empty = loading ? t('common.loading') : list.length ? t('ebomParts.groups.noMatch') : t('ebomParts.groups.empty');
  return (
    <>
      <FilterBar>
        <FindInput value={find} onChange={setFind} placeholder={t('ebomParts.groups.find')} aria-label={t('ebomParts.groups.find')} clearLabel={t('setup.clearFind')} className="w-full sm:flex-1 sm:max-w-md min-w-[220px]" />
        <ProcessSelect value={process} onChange={onProcess} />
        <span className={`ml-auto ${MUTED}`}>{t('groups.shown', { shown: rows.length, total: list.length })}</span>
      </FilterBar>
      <Panel className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className={`${TABLE} min-w-[900px]`} aria-label={t('ebomParts.groups.title')}>
            <thead className={THEAD}><tr>{COLUMNS.map(([key, width]) => <th key={key} className={`${TH} ${width}`}>{t(`ebomParts.groups.col.${key}`)}</th>)}</tr></thead>
            <tbody className={TBODY}>
              {rows.length === 0 && <EmptyState icon={Tags} colSpan={COLUMNS.length}>{empty}</EmptyState>}
              {rows.map((g) => <GroupRow key={g.id} group={g} canEdit={canEdit} onEdit={onEdit} onDelete={remove} />)}
            </tbody>
          </table>
        </div>
        {edit && <GroupDrawer key={edit.kind === 'new' ? 'new' : `${edit.kind}${edit.group.id}`} edit={edit} groups={list} onSave={(r) => (onEdit(null), onSave(r))} onClose={() => onEdit(null)} />}
      </Panel>
    </>
  );
};
