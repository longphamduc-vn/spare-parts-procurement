import React, { useState } from 'react';
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Cpu } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import type { EmNoRecord } from '../../../types/equipment';
import { EmptyState } from '../../common/EmptyState';
import { buttonClass } from '../../common/Drawer';
import { ProcessTags } from '../processNames';
import { EmNoBudgetText } from './EmNoUi';
import type { EquipmentRow, LineNode, ProcessNode } from './equipmentModel';
import { EquipmentKindBadge, LinksCell, TeamCell, type EquipmentKind } from './equipmentUi';

const COLUMNS = 5;
const INDENT = { line: 'pl-3', process: 'pl-8', emNo: 'pl-14' } as const;
const MUTED = 'py-1.5 px-3 text-slate-600 dark:text-slate-300 truncate';
const NOTE = 'text-[10px] text-slate-500 dark:text-slate-400 shrink-0';
const processId = (line: string, code: string) => `p:${line}:${code}`;

interface TreeProps {
  nodes: readonly LineNode[];
  onOpenLine?: (id: string) => void;
  onOpenEmNo: (record: EmNoRecord) => void;
  emptyText: string;
}

/** Lines open and processes folded at first; `toggled` holds the entries switched from that. */
function useFolding(nodes: readonly LineNode[]) {
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
  const isOpen = (id: string, kind: 'line' | 'process') => (kind === 'line' ? !toggled.has(id) : toggled.has(id));
  const toggle = (id: string) =>
    setToggled((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const expandAll = () => setToggled(new Set(nodes.flatMap((n) => n.processes.map((p) => processId(n.id, p.code)))));
  const collapseAll = () => setToggled(new Set(nodes.map((n) => n.id)));
  return { isOpen, toggle, expandAll, collapseAll };
}

/** The name cell of a line or process: fold button, level badge, name and a note. */
const NameCell: React.FC<{ kind: EquipmentKind; name: string; note: string; open?: boolean; onToggle?: () => void }> = ({ kind, name, note, open, onToggle }) => {
  const { t } = useLanguage();
  return (
    <td className={`py-1.5 pr-3 ${INDENT[kind]}`}>
      <div className="flex items-center gap-1.5 min-w-0">
        {onToggle ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggle();
            }}
            aria-label={t('setup.org.toggle', { name })}
            aria-expanded={open}
            className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50"
          >
            {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          </button>
        ) : (
          <span className="w-[18px] shrink-0" />
        )}
        <EquipmentKindBadge kind={kind} />
        <span className={`font-semibold text-slate-800 dark:text-slate-100 truncate ${kind === 'process' ? '' : 'font-mono tabular-nums'}`} title={name}>
          {name}
        </span>
        <span className={NOTE}>{note}</span>
      </div>
    </td>
  );
};

const EmNoRow: React.FC<{ row: EquipmentRow; onOpen: (record: EmNoRecord) => void }> = ({ row, onOpen }) => {
  const r = row.record;
  const equipment = [r.machine, r.unit, r.assembly].filter(Boolean).join(' · ');
  return (
    <tr onClick={() => onOpen(r)} className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40">
      <NameCell kind="emNo" name={r.emNo} note="" />
      <td className={MUTED} title={equipment}>{equipment || '—'}</td>
      <td className={MUTED}><TeamCell row={row} /></td>
      <td className={MUTED}><EmNoBudgetText budget={row.budget} /></td>
      <td className="py-1.5 px-3"><LinksCell row={row} /></td>
    </tr>
  );
};

type Folding = ReturnType<typeof useFolding>;

const ProcessRows: React.FC<{ line: string; process: ProcessNode; folding: Folding; onOpenEmNo: (record: EmNoRecord) => void }> = ({ line, process, folding, onOpenEmNo }) => {
  const { t } = useLanguage();
  const id = processId(line, process.code);
  const open = folding.isOpen(id, 'process');
  const note = [process.name, process.onLine ? '' : t('setup.equipment.notOnLine')].filter(Boolean).join(' · ');
  return (
    <>
      <tr onClick={process.rows.length ? () => folding.toggle(id) : undefined} className={process.rows.length ? 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40' : ''}>
        <NameCell kind="process" name={process.code} note={note} open={open} onToggle={process.rows.length ? () => folding.toggle(id) : undefined} />
        <td className={MUTED} colSpan={COLUMNS - 1}>{t('setup.equipment.emNos', { n: process.rows.length })}</td>
      </tr>
      {open && process.rows.map((r) => <EmNoRow key={r.id} row={r} onOpen={onOpenEmNo} />)}
    </>
  );
};

const LineRows: React.FC<{ node: LineNode; folding: Folding; onOpenLine?: (id: string) => void; onOpenEmNo: (record: EmNoRecord) => void }> = ({ node, folding, onOpenLine, onOpenEmNo }) => {
  const { t } = useLanguage();
  const open = folding.isOpen(node.id, 'line');
  const clickable = !!onOpenLine && !!node.line;
  const status = !node.line ? t('setup.equipment.unknownLine') : node.line.active ? '' : t('setup.equipment.inactive');
  // Every EM No of a line shares factory, shop, group line and floor: read them from the first.
  const first = node.processes.find((p) => p.rows.length)?.rows[0]?.record;
  const decoded = first ? t('emNo.decoded', { factory: first.factory, shop: first.shop, group: first.groupLine, floor: first.floor, line: first.line }) : '';
  const note = [status, decoded].filter(Boolean).join(' · ');
  return (
    <>
      <tr
        onClick={clickable ? () => onOpenLine(node.id) : undefined}
        className={`${clickable ? 'cursor-pointer' : ''} bg-slate-50/70 dark:bg-slate-800/30 hover:bg-slate-50 dark:hover:bg-slate-800/40`}
      >
        <NameCell kind="line" name={node.id} note={note} open={open} onToggle={node.processes.length ? () => folding.toggle(node.id) : undefined} />
        <td className="py-1.5 px-3">{node.line && <ProcessTags codes={node.line.processes} max={6} />}</td>
        <td className={MUTED} colSpan={COLUMNS - 2}>
          {t('setup.equipment.emNos', { n: node.count })}
          {!!node.line?.models?.length && ` · ${t('setup.equipment.models', { list: node.line.models.join(', ') })}`}
        </td>
      </tr>
      {open && node.processes.map((p) => <ProcessRows key={p.code} line={node.id} process={p} folding={folding} onOpenEmNo={onOpenEmNo} />)}
    </>
  );
};

/** Line › Process › EM No with counts; a line opens its drawer, an EM No its own. */
export const EquipmentTree: React.FC<TreeProps> = ({ nodes, onOpenLine, onOpenEmNo, emptyText }) => {
  const { t } = useLanguage();
  const folding = useFolding(nodes);
  return (
    <div className="overflow-x-auto">
      <div className="flex justify-end gap-2 px-3 py-2">
        <button type="button" onClick={folding.expandAll} className={`${buttonClass.secondary} whitespace-nowrap`}>
          <ChevronsUpDown className="w-3.5 h-3.5" /> {t('common.expandAll')}
        </button>
        <button type="button" onClick={folding.collapseAll} className={`${buttonClass.secondary} whitespace-nowrap`}>
          <ChevronsDownUp className="w-3.5 h-3.5" /> {t('common.collapseAll')}
        </button>
      </div>
      <table className="w-full table-fixed text-left text-xs" aria-label={t('setup.org.viewTree')}>
        <thead className="bg-slate-50 dark:bg-slate-800/60 text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
          <tr>
            <th className="py-2 px-3">{t('setup.org.col.name')}</th>
            <th className="py-2 px-3 w-64">{t('setup.equipment.col.equipment')}</th>
            <th className="py-2 px-3 w-40">{t('emNo.col.team')}</th>
            <th className="py-2 px-3 w-44">{t('emNo.col.budget')}</th>
            <th className="py-2 px-3 w-24">{t('emNo.col.links')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {nodes.length === 0 ? (
            <EmptyState icon={Cpu} colSpan={COLUMNS}>
              {emptyText}
            </EmptyState>
          ) : (
            nodes.map((n) => <LineRows key={n.id} node={n} folding={folding} onOpenLine={onOpenLine} onOpenEmNo={onOpenEmNo} />)
          )}
        </tbody>
      </table>
    </div>
  );
};
