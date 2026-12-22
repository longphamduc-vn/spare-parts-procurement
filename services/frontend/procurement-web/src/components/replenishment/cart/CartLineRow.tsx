import React from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, Copy, OctagonX, Trash2 } from 'lucide-react';
import { useProcurement } from '../../../context/ProcurementContext';
import { useReplenishment } from '../../../context/ReplenishmentContext';
import { useLanguage } from '../../../context/LanguageContext';
import { inputClass } from '../../common/Drawer';
import { CodeCell, DescriptionCell } from '../../qcode/table/QCodeCells';
import type { ItemOpen } from '../../qcode/ItemDetailHost';
import type { NexacroItemInfo } from '../../../data/nexacroItems';
import type { PurchasePrepItem } from '../../../types/replenishment';
import { type LineCheck, linesOf } from '../../../utils/purchasePrep';
import { CartLineDetail, processChipLabel, useIssueText } from '../CartLineDetail';
import { useProcessName } from '../../setup/processNames';
import { QUOTE_PURPOSES } from '../../../utils/requisitionPurpose';
import type { QuotePurpose } from '../../../types/requisition';

/** Number of columns of the list (the expanded form spans them all). */
export const CART_COLUMNS = 10;

const td = 'py-2.5 px-2';
const cellInput = `${inputClass} py-1`;
const stop = (e: React.MouseEvent) => e.stopPropagation();

/** The checks of a line on one line: Ready, or counts of what is missing and what to look at. */
export const ChecksCell: React.FC<{ check: LineCheck }> = ({ check }) => {
  const { t } = useLanguage();
  const text = useIssueText();
  if (check.level === 'OK') {
    return (
      <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold dark:text-emerald-400">
        <CheckCircle2 className="w-3.5 h-3.5" /> {t('purchasePrep.ready')}
      </span>
    );
  }
  const blocks = check.issues.filter((i) => i.level === 'BLOCK').length;
  const warns = check.issues.filter((i) => i.level === 'WARN').length;
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap" title={check.issues.map(text).join('\n')}>
      {blocks > 0 && (
        <span className="inline-flex items-center gap-1 font-semibold text-rose-600 dark:text-rose-400">
          <OctagonX className="w-3 h-3 shrink-0" /> {t('purchasePrep.missingCount', { count: blocks })}
        </span>
      )}
      {warns > 0 && (
        <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
          <AlertTriangle className="w-3 h-3 shrink-0" /> {warns === 1 ? t('purchasePrep.warningOne') : t('purchasePrep.warningCount', { count: warns })}
        </span>
      )}
    </span>
  );
};

/** Demand type and usage plan of a purchase line. */
const PurchaseCells: React.FC<{ line: PurchasePrepItem; set: (patch: Partial<PurchasePrepItem>) => void }> = ({ line, set }) => {
  const { demandReasons } = useProcurement();
  const { t } = useLanguage();
  return (
    <>
      <td className={td} onClick={stop}>
        <select
          value={line.demandType ?? ''}
          onChange={(e) => {
            const reason = demandReasons.find((r) => r.code === e.target.value);
            set({ demandType: e.target.value || undefined, priority: reason?.priority ?? line.priority });
          }}
          className={`${cellInput} !w-28`}
          aria-label={t('purchasePrep.reasonFor', { code: line.itemCode })}
        >
          <option value="">{t('purchasePrep.choose')}</option>
          {demandReasons.map((r) => (
            <option key={r.code} value={r.code}>
              {r.code}
            </option>
          ))}
        </select>
        {line.priority && (
          <div className="text-[10px] text-slate-500 mt-0.5 dark:text-slate-400">{line.priority}</div>
        )}
      </td>
      <td className={td} onClick={stop}>
        <div className="flex items-center gap-1">
          <input
            type="date"
            value={line.usageStart ?? ''}
            onChange={(e) => set({ usageStart: e.target.value || undefined })}
            className={`${cellInput} !w-[132px] font-mono tabular-nums`}
            aria-label={t('purchasePrep.usageStartFor', { code: line.itemCode })}
          />
          <span className="text-slate-500 dark:text-slate-400">–</span>
          <input
            type="date"
            value={line.usageEnd ?? ''}
            min={line.usageStart}
            onChange={(e) => set({ usageEnd: e.target.value || undefined })}
            className={`${cellInput} !w-[132px] font-mono tabular-nums`}
            aria-label={t('purchasePrep.usageEndFor', { code: line.itemCode })}
          />
        </div>
      </td>
    </>
  );
};

/** A quote line: a grey "Quote" chip with why the price is asked for, and the day it is needed by. */
const QuoteCells: React.FC<{ line: PurchasePrepItem; set: (patch: Partial<PurchasePrepItem>) => void }> = ({ line, set }) => {
  const { t } = useLanguage();
  return (
    <>
      <td className={td} onClick={stop}>
        <span className="inline-block mb-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
          {t('quoteOnly.chip')}
        </span>
        <select
          value={line.quotePurpose ?? ''}
          onChange={(e) => set({ quotePurpose: (e.target.value || undefined) as QuotePurpose | undefined })}
          className={`${cellInput} !w-28`}
          aria-label={t('quoteOnly.purposeLabel')}
        >
          <option value="">{t('quoteOnly.choose')}</option>
          {QUOTE_PURPOSES.map((p) => (
            <option key={p} value={p}>{t(`quoteOnly.purpose.${p}`)}</option>
          ))}
        </select>
      </td>
      <td className={td} onClick={stop}>
        <input
          type="date"
          value={line.quoteDueDate ?? ''}
          onChange={(e) => set({ quoteDueDate: e.target.value || undefined })}
          className={`${cellInput} !w-[132px] font-mono tabular-nums`}
          aria-label={t('quoteOnly.dueDate')}
          title={t('quoteOnly.dueDate')}
        />
      </td>
    </>
  );
};

/** One line of the purchase registration list: a compact row that expands into the full form. */
export const CartLineRow: React.FC<{
  line: PurchasePrepItem;
  item: NexacroItemInfo | null;
  check: LineCheck;
  isSel: boolean;
  isOpen: boolean;
  onToggleSelect: () => void;
  onToggleOpen: () => void;
  onRemove: () => void;
  /** Open the item's drawing or rename box (the same ones as Part lookup). */
  onOpenItem: (open: ItemOpen) => void;
  allowedProcesses: string[] | undefined;
}> = ({ line, item, check, isSel, isOpen, onToggleSelect, onToggleOpen, onRemove, onOpenItem, allowedProcesses }) => {
  const { t } = useLanguage();
  const text = useIssueText();
  const { updateCartLine, customNames, leadTimeFor, duplicateCartLine } = useReplenishment();
  const processName = useProcessName();
  const set = (patch: Partial<PurchasePrepItem>) => updateCartLine(line.id, patch);
  const lines = linesOf(line);
  const leadTime = leadTimeFor(line.itemCode);
  // Issues of a field are shown under that field in the form; only the others are listed on top.
  const general = check.issues.filter((i) => !i.field || i.field === 'item');
  return (
    <>
      <tr
        onClick={onToggleOpen}
        aria-expanded={isOpen}
        className={`cursor-pointer ${isOpen ? 'bg-blue-50/60 dark:bg-blue-950/30' : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'}`}
      >
        <td className={td} onClick={stop}>
          <input type="checkbox" checked={isSel} onChange={onToggleSelect} aria-label={t('purchasePrep.selectCode', { code: line.itemCode })} />
        </td>
        <td className="py-2.5 px-1 text-slate-500 dark:text-slate-400">
          {isOpen ? <ChevronDown className="w-4 h-4 text-blue-600" /> : <ChevronRight className="w-4 h-4" />}
        </td>
        {item ? (
          <CodeCell item={item} hasDrawing={Boolean(item.image_url || item.fdm_url)} onPreview={() => onOpenItem({ kind: 'preview', item })} />
        ) : (
          <td className={td}>
            <div className="font-mono font-bold text-slate-700 dark:text-slate-300">{line.itemCode}</div>
          </td>
        )}
        {item ? (
          <DescriptionCell item={item} customName={customNames[line.itemCode]} onEditName={() => onOpenItem({ kind: 'name', item })} />
        ) : (
          <td className={`${td} text-slate-500 dark:text-slate-400`}>{t('purchasePrep.notInCatalog')}</td>
        )}
        <td className={td} onClick={stop}>
          <div className="flex items-center gap-1.5">
            <input
              type="number"
              min={1}
              value={line.quantity}
              onChange={(e) => set({ quantity: Number(e.target.value) })}
              className={`${cellInput} !w-16 text-right font-mono tabular-nums`}
              aria-label={t('purchasePrep.qtyFor', { code: line.itemCode })}
            />
            <span className="text-slate-500 dark:text-slate-400 shrink-0">{item?.uom}</span>
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5 dark:text-slate-400 font-mono tabular-nums whitespace-nowrap">
            {item && `$${(item.unit_price_sp * line.quantity).toFixed(2)} · `}LT {leadTime !== undefined ? `${leadTime}d` : '—'}
          </div>
        </td>
        {line.purpose === 'QUOTE_ONLY' ? <QuoteCells line={line} set={set} /> : <PurchaseCells line={line} set={set} />}
        <td className={td}>
          <div className="font-semibold truncate" title={line.processStep ? processName(line.processStep) : undefined}>
            {line.processStep ? processName(line.processStep) || processChipLabel(line.processStep, t) : '—'} · {lines.length ? (lines.length > 2 ? t('purchasePrep.lineCount', { count: lines.length }) : lines.join(', ')) : t('purchasePrep.noLine')}
          </div>
          <div className="text-[10px] text-slate-500 truncate dark:text-slate-400" title={line.machineName}>
            {line.machineName ? [line.machineName, line.ebomUnit, line.ebomAssembly].filter(Boolean).join(' › ') : t('purchasePrep.noMachine')}
          </div>
        </td>
        <td className={td}>
          <ChecksCell check={check} />
        </td>
        <td className={`${td} pr-3 whitespace-nowrap`} onClick={stop}>
          <button
            type="button"
            onClick={() => duplicateCartLine(line.id)}
            title={t('purchasePrep.duplicateTip')}
            aria-label={t('purchasePrep.duplicateCode', { code: line.itemCode })}
            className="p-1 text-slate-500 hover:text-blue-600 dark:text-slate-400"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onRemove}
            aria-label={t('purchasePrep.removeCode', { code: line.itemCode })}
            className="p-1 text-slate-500 hover:text-rose-600 dark:text-slate-400"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </td>
      </tr>
      {isOpen && item && (
        <tr>
          <td colSpan={CART_COLUMNS} className="p-0 border-l-4 border-l-blue-600">
            {general.length > 0 && (
              <ul className="px-3 pt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs bg-slate-50/80 dark:bg-slate-950/60">
                {general.map((issue) => (
                  <li
                    key={issue.message}
                    className={`flex items-center gap-1 ${
                      issue.level === 'BLOCK' ? 'text-rose-600 dark:text-rose-400 font-semibold' : 'text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {issue.level === 'BLOCK' ? <OctagonX className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
                    {text(issue)}
                  </li>
                ))}
              </ul>
            )}
            <CartLineDetail line={line} item={item} onChange={set} issues={check.issues} allowedProcesses={allowedProcesses} />
          </td>
        </tr>
      )}
    </>
  );
};
