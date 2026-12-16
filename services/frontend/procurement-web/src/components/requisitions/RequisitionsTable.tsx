import React from 'react';
import { ChevronDown, ChevronRight, FileCheck } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { SortHeader, type SortState } from '../common/SortHeader';
import { CodeGroupHeader } from '../progress/CodeIssuePanel';
import { RequisitionRow } from './RequisitionRow';
import type { ItemOpen } from '../qcode/ItemDetailHost';
import type { CodeGroup, CodeIssue } from '../../utils/lecCheck';
import type { RequisitionSortField } from './requisitionList';
import type { RequisitionItem } from '../../types';
import type { useOverdueByRequisition } from '../../hooks/useOverdue';

/** A row of the list: a requisition, a Q-code group header, or a Team/Process section header. */
export type TableEntry =
  | { kind: 'req'; req: RequisitionItem }
  | { kind: 'group'; group: CodeGroup; issue: CodeIssue }
  | { kind: 'section'; key: string; label: string; count: number; amount: number; level?: 0 | 1; expanded?: boolean };

/** Which tab the table is in: the columns follow it. */
export interface TableMode {
  canReview: boolean;
  isCheck: boolean;
  isPrep: boolean;
  groupIssue: 'ACTIVE_CODE' | 'QUOTE' | null;
}

const progressTitle = (mode: TableMode) =>
  mode.groupIssue === 'QUOTE'
    ? 'reviewList.col.priceSteps'
    : mode.groupIssue === 'ACTIVE_CODE'
      ? 'reviewList.col.activeCode'
      : mode.isCheck
        ? 'reviewList.col.readiness'
        : mode.isPrep
          ? 'reviewList.col.groupOver'
          : 'reviewList.col.progress';

/** The requisitions table of the review list: selectable rows, sortable titles, code group headers. */
export const RequisitionsTable: React.FC<{
  entries: TableEntry[];
  mode: TableMode;
  sort: SortState<RequisitionSortField>;
  onSort: (field: RequisitionSortField) => void;
  selection: { ids: Set<string>; allVisible: boolean; toggleAll: () => void; toggle: (id: string) => void };
  openId: string | null;
  overdue: ReturnType<typeof useOverdueByRequisition>;
  chips?: React.ReactNode;
  stopReasonOf?: (itemCode?: string) => string;
  hideTeam?: boolean;
  onToggleSection?: (key: string) => void;
  onOpen: (req: RequisitionItem) => void;
  onOpenItem: (open: ItemOpen | null) => void;
}> = ({ entries, mode, sort, onSort, selection, openId, overdue, chips, stopReasonOf, hideTeam, onToggleSection, onOpen, onOpenItem }) => {
  const { t } = useLanguage();
  const { canReview, isCheck, isPrep, groupIssue } = mode;
  const colSpan = (canReview ? 10 : 9) + (isCheck ? 1 : 0);
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-surface dark:bg-slate-900 shadow-sm overflow-hidden">
      {chips && (
        <div className="flex flex-wrap items-center gap-1.5 px-3 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 text-xs">
          {chips}
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1360px] table-fixed text-left text-xs">
          <thead className="bg-slate-50 dark:bg-slate-800/60 text-[10px] uppercase tracking-wider whitespace-nowrap text-slate-500 border-b border-slate-200 dark:border-slate-800 dark:text-slate-400">
            <tr>
              {canReview && (
                <th className="py-2.5 px-2.5 w-10 text-center">
                  <input type="checkbox" aria-label={t('reviewList.selectAll')} checked={selection.allVisible} onChange={selection.toggleAll} />
                </th>
              )}
              <SortHeader field="code" label={t('reviewList.col.requisition')} sort={sort} onSort={onSort} className="w-32" />
              <SortHeader field="item" label="Q-Code" sort={sort} onSort={onSort} className="w-36" />
              <th className="py-2.5 px-3">{t('reviewList.col.description')}</th>
              <th className="py-2.5 px-3 w-36">{t('reviewList.col.requestor')}</th>
              <th className="py-2.5 px-3 w-40">{t('reviewList.col.whereUsed')}</th>
              <th className="py-2.5 px-3 w-36">{isCheck ? t('reviewList.col.overdueUsage') : isPrep ? t('reviewList.col.reason') : t('reviewList.col.demandOverdue')}</th>
              <SortHeader field="qty" label={t('reviewList.col.qty')} sort={sort} onSort={onSort} align="right" className="w-24" />
              <SortHeader field="amount" label={t('reviewList.col.amount')} sort={sort} onSort={onSort} align="right" className="w-32" />
              {isCheck && <th className="py-2.5 px-3 w-28">{t('reviewList.col.holder')}</th>}
              <th className="py-2.5 px-3 w-52">{t(progressTitle(mode))}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
            {entries.length === 0 ? (
              <tr>
                <td colSpan={colSpan} className="py-14 text-center text-slate-500 dark:text-slate-400">
                  <FileCheck className="w-8 h-8 mx-auto text-slate-300 mb-2" />
                  {t('reviewList.empty')}
                </td>
              </tr>
            ) : (
              entries.map((entry) =>
                entry.kind === 'section' ? (
                  <tr
                    key={`s-${entry.key}`}
                    data-section-group={entry.key}
                    onClick={() => onToggleSection?.(entry.key)}
                    className={`${
                      entry.level === 1
                        ? 'bg-slate-50/90 dark:bg-slate-800/40'
                        : 'bg-slate-100/80 dark:bg-slate-800/70'
                    } border-t border-slate-200 dark:border-slate-700 cursor-pointer hover:bg-slate-200/60 dark:hover:bg-slate-700/60 select-none`}
                  >
                    <td colSpan={colSpan} className={`py-1.5 ${entry.level === 1 ? 'pl-8 pr-3' : 'px-3'}`}>
                      <div className="flex items-center gap-2 text-xs">
                        {entry.expanded === false ? (
                          <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        )}
                        <span className={entry.level === 1 ? 'font-semibold text-slate-700 dark:text-slate-200' : 'font-bold text-slate-800 dark:text-slate-100'}>
                          {entry.label}
                        </span>
                        <span className="text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                          {t('reviewList.groupReqs', { count: entry.count })}
                        </span>
                        {entry.amount > 0 && (
                          <span className="text-[11px] font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                            ${entry.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ) : entry.kind === 'group' ? (
                  <CodeGroupHeader
                    key={`g-${entry.group.itemCode}`}
                    g={entry.group}
                    issue={entry.issue}
                    stopReason={entry.issue === 'ACTIVE_CODE' ? stopReasonOf?.(entry.group.itemCode) : undefined}
                    colSpan={colSpan}
                  />
                ) : (
                  <RequisitionRow
                    key={entry.req.id}
                    req={entry.req}
                    isOpen={openId === entry.req.id}
                    checked={selection.ids.has(entry.req.id)}
                    canReview={canReview}
                    isCheck={isCheck}
                    isPrep={isPrep}
                    groupIssue={groupIssue}
                    overdue={overdue.get(entry.req.id)}
                    stopReason={stopReasonOf?.(entry.req.itemCode)}
                    hideTeam={hideTeam}
                    onOpen={() => onOpen(entry.req)}
                    onToggle={() => selection.toggle(entry.req.id)}
                    onOpenItem={onOpenItem}
                  />
                ),
              )
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
