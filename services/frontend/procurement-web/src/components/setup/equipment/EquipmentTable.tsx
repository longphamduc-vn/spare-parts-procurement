import React from 'react';
import { Cpu } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import type { EmNoRecord } from '../../../types/equipment';
import { EmptyState } from '../../common/EmptyState';
import { EmNoBudgetText } from './EmNoUi';
import type { RowSelection } from '../organisation/useRowSelection';
import type { EquipmentRow } from './equipmentModel';
import { LinksCell, TeamCell } from './equipmentUi';
import { useProcessName } from '../processNames';

interface EquipmentTableProps {
  rows: readonly EquipmentRow[];
  onOpen: (record: EmNoRecord) => void;
  /** Left out for read-only users: no checkboxes. */
  selection?: RowSelection;
  emptyText: string;
}

const CELL = 'py-2 px-3 truncate';
const MUTED = `${CELL} text-slate-600 dark:text-slate-300`;
// Factory, shop, group line, floor and line are read from the EM No; models are the line's.
const COLUMNS = [
  ['factory', 'w-16'], ['shop', 'w-14'], ['groupLine', 'w-20'], ['floor', 'w-14'], ['line', 'w-20'], ['models', 'w-36'], ['process', 'w-20'], ['machine', 'w-32'], ['unit', 'w-28'], ['assembly', 'w-32'], ['element', 'w-40'],
  ['team', 'w-40'], ['budget', 'w-40'], ['links', 'w-24'],
] as const;

const Row: React.FC<{ row: EquipmentRow; onOpen: (record: EmNoRecord) => void; selection?: RowSelection }> = ({ row, onOpen, selection }) => {
  const { t } = useLanguage();
  const nameOf = useProcessName();
  const r = row.record;
  const checked = !!selection?.selected.has(row.id);
  return (
    <tr onClick={() => onOpen(r)} className={`cursor-pointer ${checked ? 'bg-blue-50/50 dark:bg-blue-950/20' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'}`}>
      {selection && (
        <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
          <input type="checkbox" checked={checked} onChange={() => selection.toggle(row.id)} aria-label={t('setup.selectRow', { name: r.emNo })} />
        </td>
      )}
      <td className={`${CELL} font-mono tabular-nums font-bold text-slate-800 dark:text-slate-100`}>{r.emNo}</td>
      <td className={`${MUTED} font-mono`}>{r.factory || '—'}</td>
      <td className={`${MUTED} font-mono`}>{r.shop || '—'}</td>
      <td className={`${MUTED} font-mono`}>{r.groupLine || '—'}</td>
      <td className={`${MUTED} font-mono tabular-nums`}>{r.floor || '—'}</td>
      <td className={`${MUTED} font-mono tabular-nums`}>{r.line || '—'}</td>
      <td className={MUTED} title={row.models.join(', ') || undefined}>{row.models.join(', ') || '—'}</td>
      <td className={MUTED} title={r.process ? nameOf(r.process) : undefined}>{r.process ? nameOf(r.process) : '—'}</td>
      <td className={MUTED} title={r.machine}>{r.machine || '—'}</td>
      <td className={MUTED} title={r.unit}>{r.unit || '—'}</td>
      <td className={MUTED} title={r.assembly}>{r.assembly || '—'}</td>
      <td className={MUTED} title={r.element}>{r.element || '—'}</td>
      <td className={MUTED}><TeamCell row={row} /></td>
      <td className={MUTED}><EmNoBudgetText budget={row.budget} /></td>
      <td className={CELL}><LinksCell row={row} /></td>
    </tr>
  );
};

/** One row per EM No; a click opens its drawer. */
export const EquipmentTable: React.FC<EquipmentTableProps> = ({ rows, onOpen, selection, emptyText }) => {
  const { t } = useLanguage();
  const allSelected = !!selection && rows.length > 0 && rows.every((r) => selection.selected.has(r.id));
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[1700px] table-fixed text-left text-xs" aria-label={t('setup.org.viewTable')}>
        <thead className="bg-slate-50 dark:bg-slate-800/60 text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
          <tr>
            {selection && (
              <th className="w-9 px-3 py-2">
                <input type="checkbox" checked={allSelected} onChange={selection.toggleAll} aria-label={t('setup.selectAll')} />
              </th>
            )}
            <th className="py-2 px-3 w-36">EM No</th>
            {COLUMNS.map(([key, width]) => (
              <th key={key} className={`py-2 px-3 ${width}`}>{t(`emNo.col.${key}`)}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {rows.length === 0 && (
            <EmptyState icon={Cpu} colSpan={COLUMNS.length + (selection ? 2 : 1)}>
              {emptyText}
            </EmptyState>
          )}
          {rows.map((r) => (
            <Row key={r.id} row={r} onOpen={onOpen} selection={selection} />
          ))}
        </tbody>
      </table>
    </div>
  );
};
