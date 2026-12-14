import React from 'react';
import { Network } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { EmptyState } from '../../common/EmptyState';
import { CodeTags } from '../../views/settings/masterUi';
import { BudgetCell, KindBadge } from './orgUi';
import type { OrgNode, OrgRow } from './orgModel';
import type { RowSelection } from './useRowSelection';

interface OrgTableProps {
  rows: readonly OrgRow[];
  onOpen: (node: OrgNode) => void;
  /** Left out for read-only users: no checkboxes. */
  selection?: RowSelection;
  emptyText: string;
}

const OrgTableRow: React.FC<{ row: OrgRow; onOpen: (node: OrgNode) => void; selection?: RowSelection }> = ({ row, onOpen, selection }) => {
  const { t } = useLanguage();
  const { id, node, parent } = row;
  const checked = !!selection?.selected.has(id);
  return (
    <tr onClick={() => onOpen(node)} className={`cursor-pointer ${checked ? 'bg-blue-50/50 dark:bg-blue-950/20' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'}`}>
      {selection && (
        <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
          <input type="checkbox" checked={checked} onChange={() => selection.toggle(id)} aria-label={t('setup.selectRow', { name: node.name })} />
        </td>
      )}
      <td className="py-2 px-3">
        <KindBadge kind={node.kind} />
      </td>
      <td className="py-2 px-3">
        <div className="font-semibold text-slate-800 dark:text-slate-100 truncate" title={node.name}>
          {node.name}
        </div>
        <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate" title={node.emsName}>
          {node.emsName || t('setup.org.chip.notInEms')}
        </div>
      </td>
      <td className="py-2 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-300 truncate">{node.code || '—'}</td>
      <td className="py-2 px-3 text-slate-600 dark:text-slate-300 truncate" title={parent}>
        {parent || '—'}
      </td>
      <td className="py-2 px-3">
        <CodeTags codes={node.processes} max={4} />
      </td>
      <td className="py-2 px-3 text-slate-600 dark:text-slate-300">
        <BudgetCell node={node} />
      </td>
    </tr>
  );
};

/** Teams, parts and units as one flat list; a click opens the entry's drawer. */
export const OrgTable: React.FC<OrgTableProps> = ({ rows, onOpen, selection, emptyText }) => {
  const { t } = useLanguage();
  const allSelected = !!selection && rows.length > 0 && rows.every((r) => selection.selected.has(r.id));
  return (
    <div className="overflow-x-auto">
      <table className="w-full table-fixed text-left text-xs" aria-label={t('setup.org.viewTable')}>
        <thead className="bg-slate-50 dark:bg-slate-800/60 text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
          <tr>
            {selection && (
              <th className="w-9 px-3 py-2">
                <input type="checkbox" checked={allSelected} onChange={selection.toggleAll} aria-label={t('setup.selectAll')} />
              </th>
            )}
            <th className="py-2 px-3 w-20">{t('setup.org.col.kind')}</th>
            <th className="py-2 px-3">{t('setup.org.col.name')}</th>
            <th className="py-2 px-3 w-28">{t('setup.org.col.code')}</th>
            <th className="py-2 px-3 w-48">{t('setup.org.col.parent')}</th>
            <th className="py-2 px-3 w-40">{t('setup.org.col.processes')}</th>
            <th className="py-2 px-3 w-52">{t('setup.org.col.budget')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {rows.length === 0 && (
            <EmptyState icon={Network} colSpan={selection ? 7 : 6}>
              {emptyText}
            </EmptyState>
          )}
          {rows.map((r) => (
            <OrgTableRow key={r.id} row={r} onOpen={onOpen} selection={selection} />
          ))}
        </tbody>
      </table>
    </div>
  );
};
