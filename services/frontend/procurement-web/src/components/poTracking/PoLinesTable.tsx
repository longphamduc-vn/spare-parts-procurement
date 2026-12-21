import React from 'react';
import { ClipboardList, PencilLine } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { Badge } from '../common/Badge';
import { EmptyState } from '../common/EmptyState';
import { GenericGroupRow, type useTableHierarchy } from '../common/HierarchyPopover';
import type { EmsPoLine } from '../../services/emsPoApi';
import { TD, TH } from '../common/panelUi';
import { LABEL_TEXT, STATUS_LABEL, STATUS_VARIANT, formatQty, shownDate } from './poLines';
import type { PoHierarchyLevel } from './PoLinesTab';

const MUTED = 'block truncate text-[10px] text-slate-500 dark:text-slate-400';
const CHIP = 'ml-1 rounded-full bg-slate-100 dark:bg-slate-800 px-1.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300';

/** The lines of one page: two text lines per row, only the status in colour; a click opens the line. */
export const PoLinesTable: React.FC<{
  lines: EmsPoLine[];
  onOpen: (line: EmsPoLine) => void;
  hierarchy?: ReturnType<typeof useTableHierarchy<PoHierarchyLevel>>;
}> = ({ lines, onOpen, hierarchy }) => {
  const { t } = useLanguage();
  if (lines.length === 0) {
    return <EmptyState icon={ClipboardList}>{t('poTracking.empty', 'No line for these filters. Lines come from Settings › EMS sync.')}</EmptyState>;
  }
  const levelLabel = (lvl: PoHierarchyLevel) =>
    lvl === 'budgetDept' ? 'Budget team' : lvl === 'requestorDept' ? 'Requestor dept' : lvl === 'status' ? 'Status' : 'PO No';
  const items = hierarchy
    ? hierarchy.buildItems(lines, (line, lvl) => {
        if (lvl === 'budgetDept') return line.budget_dept || '';
        if (lvl === 'requestorDept') return line.requestor_dept || '';
        if (lvl === 'status') return t(`poTracking.status.${line.status}`, STATUS_LABEL[line.status]);
        return line.po_no || '';
      })
    : lines.map((row) => ({ kind: 'row' as const, row }));
  return (
    <div className="overflow-x-auto">
      <table className="w-full table-fixed">
        <thead>
          <tr>
            <th className={`${TH} w-36`}>{t('poTracking.col.wo', 'WO No / PRV')}</th>
            <th className={TH}>{t('poTracking.col.item', 'Q-Code')}</th>
            <th className={`${TH} w-32`}>{t('poTracking.col.po', 'PO No')}</th>
            <th className={`${TH} w-48`}>{t('poTracking.col.budget', 'Budget team')}</th>
            <th className={`${TH} w-24 text-right`}>{t('poTracking.col.qty', 'Recv / PO')}</th>
            <th className={`${TH} w-24 text-right`}>{t('poTracking.col.price', 'Unit price')}</th>
            <th className={`${TH} w-36`}>{t('poTracking.col.status', 'Status')}</th>
            <th className={`${TH} w-28`}>{t('poTracking.col.delivery', 'Delivery')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {items.map((item) =>
            item.kind === 'group' ? (
              <GenericGroupRow
                key={item.node.key}
                node={item.node}
                collapsed={item.collapsed}
                colSpan={8}
                labelOf={levelLabel}
                onToggle={hierarchy!.toggleGroup}
              />
            ) : (
              <Row key={item.row.wo_no} line={item.row} onOpen={onOpen} />
            ),
          )}
        </tbody>
      </table>
    </div>
  );
};

const Row: React.FC<{ line: EmsPoLine; onOpen: (line: EmsPoLine) => void }> = ({ line, onOpen }) => {
  const { t } = useLanguage();
  const labels = line.labels.map((l) => t(`poTracking.label.${l}`, LABEL_TEXT[l]));
  if (line.ignored) labels.unshift(t('poTracking.setAside', 'Set aside'));
  return (
    <tr onClick={() => onOpen(line)} className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/60">
      <td className={TD}>
        <span className="block truncate font-mono tabular-nums">{line.wo_no}</span>
        <span className={MUTED}>
          {line.prv_no || t('poTracking.noPrv', 'No PRV')}
          {line.is_emergency && <span className={CHIP}>{t('poTracking.emergency', 'Emergency')}</span>}
        </span>
      </td>
      <td className={TD} title={line.item_desc}>
        <span className="block truncate font-mono">{line.item}</span>
        <span className={MUTED}>{line.item_desc}</span>
      </td>
      <td className={TD}>
        <span className="block truncate font-mono tabular-nums">{line.po_no || '—'}</span>
        <span className={MUTED}>{shownDate(line.po_date)}</span>
      </td>
      <td className={TD} title={line.requestor_dept}>
        <span className="flex items-center gap-1 truncate">
          <span className="truncate">{line.budget_dept || '—'}</span>
          {line.corrected.length > 0 && (
            <PencilLine className="h-3 w-3 shrink-0 text-slate-400" aria-label={t('poTracking.corrected', 'Corrected by Admin')} />
          )}
        </span>
        <span className={MUTED}>{line.requestor_dept}</span>
      </td>
      <td className={`${TD} text-right font-mono tabular-nums`}>
        {formatQty(line.receiving_qty)} / {formatQty(line.po_qty || line.request_qty)}
      </td>
      <td className={`${TD} text-right`}>
        <span className="block font-mono tabular-nums">{line.unit_price === null ? '—' : line.unit_price.toLocaleString('en-US')}</span>
        {line.unit_price !== null && line.price_provisional && <span className={MUTED}>{t('poTracking.provisional', 'PO price, provisional')}</span>}
      </td>
      <td className={TD}>
        <Badge variant={STATUS_VARIANT[line.status]}>{t(`poTracking.status.${line.status}`, STATUS_LABEL[line.status])}</Badge>
        {labels.length > 0 && <span className={MUTED}>{labels.join(' · ')}</span>}
      </td>
      <td className={`${TD} font-mono tabular-nums`}>
        <span className="block">{shownDate(line.delivery_confirm_date)}</span>
        <span className={MUTED}>{line.receiving_date ? t('poTracking.receivedOn', 'recv {{date}}', { date: line.receiving_date }) : ''}</span>
      </td>
    </tr>
  );
};
