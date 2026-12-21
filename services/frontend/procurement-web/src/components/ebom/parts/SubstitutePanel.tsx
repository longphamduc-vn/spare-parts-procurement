import React, { useState } from 'react';
import { ArrowLeftRight, Download, Edit3, FileDown, FileSpreadsheet, FileUp, Plus, Trash2 } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { useDownloadTable } from '../../../hooks/useDownloadTable';
import type { SubstituteGroupFull } from '../../../types/ebom';
import { stampedFileName } from '../../../utils/csv';
import { SUBSTITUTE_TEMPLATE, exportGroupsTable } from '../../../utils/substitutes';
import { buttonClass } from '../../common/Drawer';
import { EmptyState } from '../../common/EmptyState';
import { FindInput } from '../../common/FindInput';
import { MenuButton, type MenuItem } from '../../common/MenuButton';
import { Panel } from '../../common/Panel';
import { CodeTags } from '../../setup/masterUi';
import { MUTED, TABLE, TBODY, TD, TH, THEAD, shortTime } from '../ebomUi';
import type { SaveRequest } from './PartGroupsPanel';
import { SubstituteDrawer, substituteDraft, type SubstituteDraft } from './SubstituteDrawer';
import { SubstituteImport, asOldGroup } from './SubstituteImport';

const COLUMNS = [['name', 'w-56'], ['direction', 'w-28'], ['primary', 'w-28'], ['codes', 'w-80'], ['updated', 'w-44'], ['actions', 'w-20']] as const;

/** Export, template and (for editors) import of the groups, in the file layout of Suggestions. */
const ExcelMenu: React.FC<{ groups: readonly SubstituteGroupFull[]; canEdit: boolean; onImport: () => void }> = ({ groups, canEdit, onImport }) => {
  const { t } = useLanguage();
  const download = useDownloadTable();
  const hints = Object.fromEntries(SUBSTITUTE_TEMPLATE[0].map((_, i) => [i, t(`substituteImport.col${i}`)]));
  const save = (name: string, rows: string[][]) => download(stampedFileName(name, 'xlsx'), rows, 'Substitute groups', { columnHints: true, required: [0, 1], hints });
  const items: MenuItem[] = [
    { id: 'export', label: t('setup.menu.export'), icon: <Download className="w-3.5 h-3.5" />, disabled: !groups.length, onSelect: () => save('substitute_groups', exportGroupsTable(groups.map(asOldGroup))) },
    ...(canEdit ? [
      { id: 'template', label: t('setup.menu.template'), icon: <FileDown className="w-3.5 h-3.5" />, onSelect: () => save('substitute_groups_template', SUBSTITUTE_TEMPLATE) },
      { id: 'import', label: t('setup.menu.import'), icon: <FileUp className="w-3.5 h-3.5" />, onSelect: onImport },
    ] : []),
  ];
  return <MenuButton label={t('setup.menu.excel')} icon={<FileSpreadsheet className="w-3.5 h-3.5" />} items={items} />;
};

const GroupRow: React.FC<{ group: SubstituteGroupFull; canEdit: boolean; onEdit: (g: SubstituteGroupFull) => void; onDelete: (g: SubstituteGroupFull) => void }> = ({ group: g, canEdit, onEdit, onDelete }) => {
  const { t } = useLanguage();
  return (
    <tr className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
      <td className={TD}><div className="font-semibold truncate" title={g.name}>{g.name}</div><div className={`truncate ${MUTED}`} title={g.note}>{g.note || '—'}</div></td>
      <td className={`${TD} ${MUTED}`}>{t(`ebomParts.subs.dirShort.${g.direction}`)}</td>
      <td className={`${TD} font-mono font-bold`}>{g.primary}</td>
      <td className={TD}><CodeTags codes={g.codes} max={6} /></td>
      <td className={`${TD} ${MUTED}`}><div className="font-mono tabular-nums">{shortTime(g.updated_at)}</div><div className="truncate">{g.updated_by || g.created_by}</div></td>
      <td className={TD}>
        {canEdit && (
          <div className="flex gap-0.5">
            <button type="button" onClick={() => onEdit(g)} className={buttonClass.ghost} aria-label={t('ebomParts.subs.edit', { name: g.name })} title={t('ebomParts.subs.edit', { name: g.name })}><Edit3 className="w-3.5 h-3.5" /></button>
            <button type="button" onClick={() => onDelete(g)} className={buttonClass.ghost} aria-label={t('ebomParts.subs.delete', { name: g.name })} title={t('ebomParts.subs.delete', { name: g.name })}><Trash2 className="w-3.5 h-3.5" /></button>
          </div>
        )}
      </td>
    </tr>
  );
};

export interface SubstitutePanelProps {
  groups: readonly SubstituteGroupFull[] | null;
  loading: boolean;
  canEdit: boolean;
  /** The group being edited (from this table or a row of the codes table). */
  editing: SubstituteDraft | null;
  onEditing: (d: SubstituteDraft | null) => void;
  onSave: (r: SaveRequest) => void;
}

/** Substitute groups on the EBOM tables: codes that share one row and one quantity on every target. */
export const SubstitutePanel: React.FC<SubstitutePanelProps> = ({ groups, loading, canEdit, editing, onEditing, onSave }) => {
  const { t } = useLanguage();
  const [find, setFind] = useState('');
  const [importing, setImporting] = useState(false);
  const list = groups ?? [];
  const q = find.trim().toLowerCase();
  const rows = list.filter((g) => !q || g.name.toLowerCase().includes(q) || g.codes.some((c) => c.toLowerCase().includes(q)));
  const remove = (g: SubstituteGroupFull) => onSave({ title: t('ebomParts.subs.deleteTitle', { name: g.name }), changes: { substitute_group_deletes: [{ id: g.id, version: g.version }] } });
  const done = (r: SaveRequest) => (onEditing(null), setImporting(false), onSave(r));
  return (
    <Panel className="overflow-hidden">
      <div className="p-3 flex flex-wrap items-center gap-2 border-b border-slate-100 dark:border-slate-800">
        <FindInput value={find} onChange={setFind} placeholder={t('groups.findPlaceholder')} aria-label={t('groups.find')} clearLabel={t('setup.clearFind')} className="w-full sm:w-72" />
        <span className={`ml-auto ${MUTED}`}>{t('groups.shown', { shown: rows.length, total: list.length })}</span>
        <ExcelMenu groups={list} canEdit={canEdit} onImport={() => setImporting(true)} />
        {canEdit && <button type="button" onClick={() => onEditing(substituteDraft())} className={buttonClass.secondary}><Plus className="w-3.5 h-3.5" /> {t('groups.newGroup')}</button>}
      </div>
      <div className="overflow-x-auto">
        <table className={`${TABLE} min-w-[900px]`} aria-label={t('ebomParts.subs.title')}>
          <thead className={THEAD}><tr>{COLUMNS.map(([key, width]) => <th key={key} className={`${TH} ${width}`}>{t(`ebomParts.subs.col.${key}`)}</th>)}</tr></thead>
          <tbody className={TBODY}>
            {rows.length === 0 && <EmptyState icon={ArrowLeftRight} colSpan={COLUMNS.length}>{loading ? t('common.loading') : list.length ? t('ebomParts.subs.noMatch') : t('ebomParts.subs.empty')}</EmptyState>}
            {rows.map((g) => <GroupRow key={g.id} group={g} canEdit={canEdit} onEdit={(x) => onEditing(substituteDraft(x))} onDelete={remove} />)}
          </tbody>
        </table>
      </div>
      {editing && <SubstituteDrawer key={editing.id ?? `new${editing.codesText}`} initial={editing} groups={list} onSave={done} onClose={() => onEditing(null)} />}
      {importing && <SubstituteImport groups={list} onSave={done} onClose={() => setImporting(false)} />}
    </Panel>
  );
};
