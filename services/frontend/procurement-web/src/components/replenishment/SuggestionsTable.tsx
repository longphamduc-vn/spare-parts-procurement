import React, { useMemo, useState } from 'react';
import { AlarmClock, SkipForward } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useReplenishment } from '../../context/ReplenishmentContext';
import { useMasterData } from '../../context/MasterDataContext';
import { usePermissions } from '../../hooks/usePermissions';
import {
  buildHierarchyTree,
  flattenHierarchy,
  formatAuditDateTime,
  resolveRuleHierarchy,
  type HierarchyLevel,
} from '../../utils/replenishmentGrouping';
import { HierarchyGroupRow } from './HierarchyGroupRow';
import type { ItemStatus } from '../../services/itemsApi';
import type { ReplenishmentSuggestion, SuggestionUrgency } from '../../types/replenishment';
import type { VerdictResult } from '../../utils/qcodeVerdict';
import type { NexacroItemInfo } from '../../data/nexacroItems';
import { rowAmount, type SuggestionRow, type SuggestionSortField } from '../../utils/suggestionList';
import { SortHeader, type SortState } from '../common/SortHeader';
import { inputClass } from '../common/Drawer';
import type { ItemOpen } from '../qcode/ItemDetailHost';
import { QCodeTableHead } from '../qcode/table/QCodeTable';
import {
  CodeCell,
  DescriptionCell,
  InAppCell,
  LeadTimeCell,
  MoqCell,
  PriceCell,
  SelectCell,
  StockCell,
  VerdictCell,
  reasonTarget,
} from '../qcode/table/QCodeCells';

/** Late or empty = rose, short = amber, not due yet = grey (frontend-ui.md colour meanings). */
const URGENCY_DOT: Record<SuggestionUrgency, string> = {
  OVERDUE: 'bg-rose-500',
  OUT_OF_STOCK: 'bg-rose-500',
  BELOW_MIN: 'bg-amber-500',
  UPCOMING: 'bg-slate-400',
};

type T = (key: string, params?: Record<string, string | number>) => string;

/** Why the code is suggested (first line) and the side notes (second, muted line; whole text in the tooltip). */
export function reasonLines(s: ReplenishmentSuggestion, uom: string, t: T, teamName: (id: string) => string): { main: string; note: string } {
  const main: string[] = [];
  if (s.triggers.includes('PERIODIC') && s.daysUntilDue !== undefined) {
    main.push(s.daysUntilDue <= 0 ? t('suggestions.reasonOverdue', { days: -s.daysUntilDue }) : t('suggestions.reasonDueIn', { days: s.daysUntilDue }));
  }
  if (s.triggers.includes('MIN_STOCK')) {
    main.push(t(s.groupId ? 'suggestions.reasonShortGroup' : 'suggestions.reasonShort', { available: s.availableQty ?? 0, shortfall: s.shortfall ?? 0 }));
  }
  const note: string[] = [`${teamName(s.team)} · ${s.processStep ?? t('suggestions.anyProcess')}`];
  if (s.purchaseCode !== s.itemCode) note.push(t('suggestions.substituteShort', { code: s.itemCode }));
  if (s.openQty > 0) note.push(t('suggestions.reasonOpen', { qty: s.openQty }));
  if (s.transferQty > 0) note.push(t('suggestions.transfer', { qty: s.transferQty, uom }));
  if (s.minStockMode && s.minStockMode !== 'OWN') note.push(t(s.minStockMode === 'SHARED' ? 'suggestions.sharedMin' : 'suggestions.pooledMin'));
  if (s.otherTeams.length > 0) note.push(t('suggestions.alsoRules', { teams: s.otherTeams.map(teamName).join(', ') }));
  return { main: main.join(' · '), note: note.join(' · ') };
}

const td = 'py-2 px-2';
/** Same look as the rule button of the In app column. */
const iconButton =
  'p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 dark:text-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500';

/**
 * The suggestions in Part lookup's own table (qcode/table): the same columns and cells, plus the
 * suggestion's reason, the quantity to buy, and hide / skip next to the rule button.
 */
export const SuggestionsTable: React.FC<{
  rows: SuggestionRow[];
  grouped?: boolean;
  levels?: readonly HierarchyLevel[];
  sort: SortState<SuggestionSortField>;
  onSort: (field: SuggestionSortField) => void;
  selected: ReadonlySet<string>;
  onToggle: (ruleId: string) => void;
  onToggleAll: () => void;
  statusFor: (code: string) => ItemStatus | null | undefined;
  ssoMode: boolean;
  verdictFor: (item: NexacroItemInfo) => VerdictResult;
  onOpen: (open: ItemOpen) => void;
  onQty: (ruleId: string, qty: number) => void;
  onAdd: (s: ReplenishmentSuggestion) => void;
  onSnooze: (s: ReplenishmentSuggestion) => void;
  onSkip: (s: ReplenishmentSuggestion) => void;
  onEditRule: (ruleId: string) => void;
}> = ({ rows, grouped = true, levels, sort, onSort, selected, onToggle, onToggleAll, statusFor, ssoMode, verdictFor, onOpen, onQty, onAdd, onSnooze, onSkip, onEditRule }) => {
  const { t } = useLanguage();
  const can = usePermissions();
  const { ruleById, teamName, leadTimeFor, openReqsByCode, rulesByCode, groupByCode, cartCountByCode, customNames } = useReplenishment();
  const { emIndex, lines } = useMasterData();
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.s.ruleId));

  const toggleGroup = (key: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const items = useMemo(() => {
    if (!grouped || (levels && levels.length === 0)) return rows.map((row) => ({ kind: 'row' as const, row }));
    const ctx = {
      teamName,
      emIndex,
      lines,
      anyProcessLabel: t('suggestions.anyProcess'),
      unassignedLabel: '—',
    };
    const tree = buildHierarchyTree(
      rows,
      (r) => resolveRuleHierarchy(ruleById.get(r.s.ruleId), { team: r.s.team, processStep: r.s.processStep }, ctx),
      '—',
      levels,
    );
    return flattenHierarchy(tree, collapsed);
  }, [grouped, levels, rows, ruleById, teamName, emIndex, lines, t, collapsed]);

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <QCodeTableHead
          sort={sort}
          onSort={onSort}
          keys={{ code: 'code', stock: 'stock', leadTime: 'leadTime', price: 'price' }}
          allSelected={allSelected}
          onToggleAll={onToggleAll}
          afterDescription={
            <>
              <th className={`${td} min-w-[150px]`}>{t('suggestions.colReason')}</th>
              <th className={`${td} w-28`}>{t('suggestions.colCycleSafety')}</th>
              <th className={`${td} w-36`}>{t('suggestions.colAudit')}</th>
            </>
          }
          beforeInApp={<SortHeader field="amount" label={t('suggestions.qty')} sort={sort} onSort={onSort} className="w-24" align="right" title={t('suggestions.colAmount')} />}
        />
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
          {items.map((entry) => {
            if (entry.kind === 'group') {
              return (
                <HierarchyGroupRow
                  key={entry.node.key}
                  node={entry.node}
                  collapsed={entry.collapsed}
                  colSpan={13}
                  onToggle={toggleGroup}
                />
              );
            }
            const r = entry.row;
            const { s, item } = r;
            const rule = ruleById.get(s.ruleId);
            const code = item.item_code;
            const status = statusFor(code);
            const amount = rowAmount(r);
            const reason = reasonLines(s, item.uom, t, teamName);
            const isSelected = selected.has(s.ruleId);
            const cartCount = cartCountByCode.get(code) ?? 0;
            const open = (kind: ItemOpen['kind'], focus?: ItemOpen['focus']) => onOpen({ kind, item, focus, focusKey: Date.now() });
            const cycleText = rule?.periodic ? t('rules.every', { n: rule.periodic.intervalDays }) : '—';
            const safetyText =
              rule?.minStock !== undefined
                ? rule.targetStock !== undefined
                  ? `${t('suggestions.safetyLabel')} ${rule.minStock} → ${rule.targetStock}`
                  : `${t('suggestions.safetyLabel')} ${rule.minStock}`
                : '—';
            const registeredBy = rule?.createdByName || rule?.ownerName || '—';
            const updatedBy = rule?.updatedByName || rule?.updatedBy || rule?.ownerName || '—';
            const registeredAt = formatAuditDateTime(rule?.createdAt);
            const updatedAt = formatAuditDateTime(rule?.updatedAt);
            return (
              <tr
                key={s.ruleId}
                aria-label={t('suggestions.detailsOf', { code })}
                onClick={() => open('detail')}
                className={`cursor-pointer ${isSelected ? 'bg-blue-50/50 dark:bg-blue-950/20' : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'} ${
                  s.inPrepList || s.hasOpenRequisition ? 'opacity-60' : ''
                }`}
              >
                <SelectCell code={code} selected={isSelected} onToggle={() => onToggle(s.ruleId)} />
                <CodeCell item={item} hasDrawing={Boolean(item.image_url || item.fdm_url)} onPreview={() => open('preview')} />
                <DescriptionCell item={item} customName={customNames[code]} onEditName={() => open('name')} />
                <td className={td}>
                  <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300" title={reason.main}>
                    <span className={`w-2 h-2 rounded-full shrink-0 ${URGENCY_DOT[s.urgency]}`} aria-label={t(`suggestions.urgency${s.urgency}`)} />
                    <span className="line-clamp-1">{reason.main}</span>
                  </div>
                  <div className={`line-clamp-1 ${s.blocked ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500 dark:text-slate-400'}`} title={reason.note}>
                    {s.blocked ? `${t('suggestions.blocked')} · ${reason.note}` : reason.note}
                  </div>
                </td>
                <td className={td}>
                  <div className="text-slate-700 dark:text-slate-300 whitespace-nowrap truncate" title={cycleText}>{cycleText}</div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap truncate" title={safetyText}>{safetyText}</div>
                </td>
                <td className={td}>
                  <div className="text-slate-700 dark:text-slate-300 whitespace-nowrap truncate" title={`${registeredAt} · ${registeredBy}`}>
                    <span className="font-mono tabular-nums">{registeredAt.slice(0, 10)}</span> · {registeredBy}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap truncate" title={`${t('suggestions.updatedByShort')}: ${updatedBy} (${updatedAt})`}>
                    {t('suggestions.updatedByShort')}: {updatedBy}
                  </div>
                </td>
                <VerdictCell verdict={verdictFor(item)} onReason={(why) => open('detail', reasonTarget(why))} />
                <StockCell item={item} status={status} ssoMode={ssoMode} onOpen={() => open('detail', { tab: 'overview', anchor: 'stock' })} />
                <MoqCell item={item} />
                <LeadTimeCell item={item} teamLeadTime={leadTimeFor(code)} />
                <PriceCell item={item} status={status} ssoMode={ssoMode} onHistory={() => open('detail', { tab: 'statusHistory' })} />
                <td className={`${td} text-right`} onClick={(e) => e.stopPropagation()}>
                  <input
                    type="number"
                    min={1}
                    value={r.qty}
                    onChange={(e) => onQty(s.ruleId, Number(e.target.value))}
                    className={`${inputClass} !w-16 !py-1 text-right font-mono`}
                    aria-label={t('suggestions.qtyFor', { code })}
                  />
                  <div className="text-[10px] mt-0.5 font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">{amount !== null ? `≈ $${amount.toFixed(2)}` : '—'}</div>
                </td>
                <InAppCell
                  badges={{
                    openReqs: openReqsByCode.get(code) ?? [],
                    rules: rulesByCode.get(code) ?? [],
                    teamName,
                    group: groupByCode.get(code),
                    onSelect: (target) => open('detail', target),
                  }}
                  onRule={can.editRules ? () => onEditRule(s.ruleId) : undefined}
                  ruleTitle={t('suggestions.editRule')}
                  after={
                    can.editRules && (
                      <>
                        <button type="button" onClick={() => onSnooze(s)} title={t('suggestions.snoozeTip')} aria-label={t('suggestions.snoozeTip')} className={iconButton}>
                          <AlarmClock className="w-4 h-4" />
                        </button>
                        {ruleById.get(s.ruleId)?.periodic && (
                          <button type="button" onClick={() => onSkip(s)} title={t('suggestions.skipCycle')} aria-label={t('suggestions.skipCycle')} className={iconButton}>
                            <SkipForward className="w-4 h-4" />
                          </button>
                        )}
                      </>
                    )
                  }
                  onCart={can.registerPurchases && !s.inPrepList ? () => onAdd(s) : undefined}
                  cartTitle={t(s.blocked ? 'suggestions.addAnyway' : 'suggestions.addToPrep')}
                  cartCount={cartCount}
                />
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};
