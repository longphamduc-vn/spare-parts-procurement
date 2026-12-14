import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Pin, PinOff } from 'lucide-react';
import type { RequisitionItem } from '../../types/requisition';
import { NO_GROUP } from '../../utils/reasonGroups';
import { processKey } from '../../utils/sgTarget';
import { isAnyProcess } from '../../utils/masterData';
import { usePersistentState } from '../../hooks/usePersistentState';
import { useLanguage } from '../../context/LanguageContext';
import type { Translate } from '../../i18n/translate';

export const usd = (n: number) => `$${Math.round(n).toLocaleString()}`;
const amountOf = (r: RequisitionItem) => (r.approvedQuantity ?? r.quantity) * (r.estimatedPrice || 0);
export const processLabel = (p: string) => (isAnyProcess(p) ? 'Any process' : p);
export const groupName = (g: string, t: Translate) => (g === NO_GROUP ? t('lecOverview.notGrouped') : g);

type Cell = { count: number; amount: number; over: number };
const add = (c: Cell | undefined, r: RequisitionItem): Cell => ({
  count: (c?.count ?? 0) + 1,
  amount: (c?.amount ?? 0) + amountOf(r),
  over: (c?.over ?? 0) + (r.overPurchase ? 1 : 0),
});

/** Count, amount and over purchases of a list. */
export function totalOf(reqs: readonly RequisitionItem[]): Cell {
  return reqs.reduce<Cell>((c, r) => add(c, r), { count: 0, amount: 0, over: 0 });
}

/** A block that folds to its title and a one-line summary, so the list below moves up. */
export const Fold: React.FC<{ title: string; summary: React.ReactNode; open: boolean; onToggle: () => void; children: React.ReactNode }> = ({ title, summary, open, onToggle, children }) => (
  <div className="rounded-2xl bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs">
    <button type="button" aria-expanded={open} onClick={onToggle} className="w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded-2xl">
      {open ? <ChevronDown className="w-4 h-4 text-slate-400" /> : <ChevronRight className="w-4 h-4 text-slate-400" />}
      <span className="font-bold">{title}</span>
      <span className="text-slate-500 truncate dark:text-slate-400">{summary}</span>
    </button>
    {open && <div className="px-3 pb-2">{children}</div>}
  </div>
);

/**
 * The overview blocks side by side (wide screens), with a pin: pinned, they stay at the top of
 * the page while the list scrolls under them (their own scroll when taller than half the screen).
 */
export const OverviewPanels: React.FC<{ pinKey: string; children: React.ReactNode }> = ({ pinKey, children }) => {
  const [pinned, setPinned] = usePersistentState<boolean>(pinKey, false);
  // Pinned just under the page header, which is sticky too and changes height with its content.
  const [top, setTop] = useState(0);
  useEffect(() => {
    if (!pinned) return;
    const header = document.querySelector('header');
    const measure = () => setTop(header?.getBoundingClientRect().height ?? 0);
    measure();
    const ro = typeof ResizeObserver !== 'undefined' && header ? new ResizeObserver(measure) : null;
    if (ro && header) ro.observe(header);
    return () => ro?.disconnect();
  }, [pinned]);
  return (
    <div
      className={pinned ? 'sticky z-20 -mx-1 px-1 pb-1 bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur max-h-[50vh] overflow-y-auto shadow-sm' : ''}
      style={pinned ? { top } : undefined}
    >
      <div className="flex justify-end -mb-1">
        <button
          type="button"
          aria-pressed={pinned}
          onClick={() => setPinned(!pinned)}
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-blue-600 dark:text-slate-400"
          title={pinned ? 'Let it scroll with the page' : 'Keep it at the top while the list scrolls'}
        >
          {pinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
          {pinned ? 'Unpin overview' : 'Pin overview'}
        </button>
      </div>
      <div className="grid gap-2 xl:grid-cols-2 items-start">{children}</div>
    </div>
  );
};

/**
 * Process x LEC's reason group, compact: amount and requisition count in each cell, over purchases
 * flagged. Clicking a process, a group or a cell picks it (ALL = every one).
 */
export const ReasonMatrix: React.FC<{
  queue: readonly RequisitionItem[];
  process: string;
  reason: string;
  onPick: (process: string, reason: string) => void;
  label?: string;
  /** Opens a requisition from the over purchase detail. */
  onOpen?: (r: RequisitionItem) => void;
}> = ({ queue, process, reason, onPick, label = 'LEC overview', onOpen }) => {
  // Over purchase detail of a cell, a process, a group or everything (ALL).
  const [overAt, setOverAt] = useState<{ p: string; r: string } | null>(null);
  const reasonOf = (r: RequisitionItem) => r.reasonGroup || NO_GROUP;
  const cells = new Map<string, Cell>();
  const byProcess = new Map<string, Cell>();
  const byReason = new Map<string, Cell>();
  for (const r of queue) {
    const k = `${processKey(r)}|${reasonOf(r)}`;
    cells.set(k, add(cells.get(k), r));
    byProcess.set(processKey(r), add(byProcess.get(processKey(r)), r));
    byReason.set(reasonOf(r), add(byReason.get(reasonOf(r)), r));
  }
  const { t } = useLanguage();
  const total = totalOf(queue);
  const sortDesc = (m: Map<string, Cell>) => [...m.entries()].sort((a, b) => b[1].amount - a[1].amount).map(([k]) => k);
  const processRows = sortDesc(byProcess);
  // Not grouped last: it is what is left to do, not a reason.
  const reasonCols = sortDesc(byReason).sort((a, b) => Number(a === NO_GROUP) - Number(b === NO_GROUP));
  const on = (p: string, r: string) => process === p && reason === r;
  const sel = (active: boolean) => (active ? 'bg-blue-600 text-white [&_*]:text-white' : 'hover:bg-slate-100 dark:hover:bg-slate-800');
  const amountText = (c: Cell) => (
    <span className="whitespace-nowrap">
      <span className="font-mono font-bold">{usd(c.amount)}</span>
      <span className="text-[10px] text-slate-500 dark:text-slate-400"> ·{c.count}</span>
    </span>
  );
  // ⚑n: its own button, next to the amount, opening the over purchase detail.
  const overButton = (c: Cell | undefined, p: string, r: string) =>
    c && c.over > 0 ? (
      <button
        type="button"
        aria-label={`Over purchases ${p === 'ALL' ? 'all processes' : p} ${r === 'ALL' ? 'all groups' : groupName(r, t)}`}
        aria-expanded={overAt?.p === p && overAt?.r === r}
        onClick={() => setOverAt(overAt?.p === p && overAt?.r === r ? null : { p, r })}
        className="ml-0.5 px-1 rounded text-[10px] font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950"
        title={t('lecOverview.seeOverPurchases')}
      >
        ⚑{c.over}
      </button>
    ) : null;
  const cellText = (c: Cell | undefined, p: string, r: string) =>
    c ? (
      <span className="whitespace-nowrap">
        {amountText(c)}
        {overButton(c, p, r)}
      </span>
    ) : (
      <span className="text-slate-300">—</span>
    );
  const overList = overAt
    ? queue.filter((q) => q.overPurchase && (overAt.p === 'ALL' || processKey(q) === overAt.p) && (overAt.r === 'ALL' || reasonOf(q) === overAt.r))
    : [];

  return (
    <div className="overflow-x-auto">
      <table aria-label={label} className="text-[11px]">
        <thead className="text-[10px] uppercase text-slate-500 align-bottom dark:text-slate-400">
          <tr>
            <th className="p-0.5 text-left">
              <button type="button" aria-label="All processes and reasons" onClick={() => onPick('ALL', 'ALL')} className={`px-1.5 py-0.5 rounded font-bold ${sel(on('ALL', 'ALL'))}`}>
                {t('lecOverview.all')}
              </button>
            </th>
            {reasonCols.map((c) => (
              <th key={c} className="p-0.5 text-right max-w-[6rem]" title={groupName(c, t)}>
                <button type="button" aria-label={`Reason ${c}`} onClick={() => onPick('ALL', c)} className={`w-full text-right px-1 py-0.5 rounded leading-tight line-clamp-2 ${sel(on('ALL', c))}`}>
                  {groupName(c, t)}
                </button>
              </th>
            ))}
            <th className="p-0.5 px-1 text-right">{t('lecOverview.total')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {processRows.map((p) => (
            <tr key={p}>
              <td className="p-0.5">
                <button type="button" aria-label={`Process ${p}`} onClick={() => onPick(p, 'ALL')} className={`px-1.5 py-0.5 rounded font-bold ${sel(on(p, 'ALL'))}`}>
                  {processLabel(p)}
                </button>
              </td>
              {reasonCols.map((c) => {
                const cell = cells.get(`${p}|${c}`);
                return (
                  <td key={c} className="p-0.5 text-right">
                    {cell ? (
                      <span className="whitespace-nowrap">
                        <button type="button" aria-label={`Process ${p} reason ${c}`} onClick={() => onPick(p, c)} className={`px-1 py-0.5 rounded ${sel(on(p, c))}`}>
                          {amountText(cell)}
                        </button>
                        {overButton(cell, p, c)}
                      </span>
                    ) : (
                      <span className="px-1">{cellText(undefined, p, c)}</span>
                    )}
                  </td>
                );
              })}
              <td className="p-0.5 px-1 text-right bg-slate-50 dark:bg-slate-800/50">{cellText(byProcess.get(p), p, 'ALL')}</td>
            </tr>
          ))}
          <tr className="bg-slate-50 dark:bg-slate-800/50 font-bold">
            <td className="p-0.5 px-1.5">{t('lecOverview.total')}</td>
            {reasonCols.map((c) => (
              <td key={c} className="p-0.5 px-1 text-right">
                {cellText(byReason.get(c), 'ALL', c)}
              </td>
            ))}
            <td className="p-0.5 px-1 text-right">{cellText(total, 'ALL', 'ALL')}</td>
          </tr>
        </tbody>
      </table>
      {overAt && (
        <div role="region" aria-label="Over purchase detail" className="mt-2 p-2 rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/60 dark:bg-amber-950/20">
          <div className="flex items-center justify-between mb-1">
            <span className="font-bold text-amber-800 dark:text-amber-300">
              {t('lecOverview.overPurchase')}: {[overAt.p === 'ALL' ? t('lecOverview.allProcesses') : processLabel(overAt.p), overAt.r === 'ALL' ? t('lecOverview.allGroups') : groupName(overAt.r, t)].join(' · ')} ({overList.length})
            </span>
            <button type="button" onClick={() => setOverAt(null)} className="text-slate-500 hover:underline dark:text-slate-400">
              {t('lecOverview.close')}
            </button>
          </div>
          <table className="w-full text-[11px]">
            <tbody className="divide-y divide-amber-100 dark:divide-amber-900/50">
              {overList.map((q) => (
                <tr key={q.id}>
                  <td className="py-0.5 pr-2 font-mono whitespace-nowrap">
                    {onOpen ? (
                      <button type="button" onClick={() => onOpen(q)} className="text-blue-600 hover:underline">
                        {q.code}
                      </button>
                    ) : (
                      q.code
                    )}
                  </td>
                  <td className="py-0.5 pr-2 truncate max-w-[14rem]" title={q.customName || q.title}>
                    {q.customName || q.title}
                  </td>
                  <td className="py-0.5 pr-2 whitespace-nowrap">{processLabel(processKey(q))}</td>
                  <td className="py-0.5 pr-2 text-right font-mono whitespace-nowrap">
                    {(q.approvedQuantity ?? q.quantity)} {q.unit} · {usd(amountOf(q))}
                  </td>
                  <td className="py-0.5 font-semibold text-amber-800 dark:text-amber-300">{q.overPurchaseReason || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">{t('lecOverview.matrixHint')}</p>
    </div>
  );
};
