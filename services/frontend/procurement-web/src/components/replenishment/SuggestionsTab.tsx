import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePermissions } from '../../hooks/usePermissions';
import { AlarmClock, CheckCircle2, Download, FileUp, Repeat, ShoppingCart } from 'lucide-react';
import { useProcurement } from '../../context/ProcurementContext';
import { useReplenishment } from '../../context/ReplenishmentContext';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../common/Toast';
import { buttonClass } from '../common/Drawer';
import { FilterChips } from '../common/FilterChips';
import { FindInput } from '../common/FindInput';
import { ChipStrip, FilterBar } from '../common/FilterBar';
import { OrgViewSwitch } from '../setup/organisation/orgUi';
import { ScopeFilter, useScopeFilter } from '../setup/ScopeFilter';
import { HierarchyConfigPopover } from './HierarchyConfigPopover';
import { usePersistentState } from '../../hooks/usePersistentState';
import {
  DEFAULT_HIERARCHY_CONFIG,
  HIERARCHY_STORAGE_KEY,
  effectiveHierarchyLevels,
  type HierarchyConfig,
} from '../../utils/replenishmentGrouping';
import { nextSort, type SortState } from '../common/SortHeader';
import { ItemDetailHost, type ItemOpen } from '../qcode/ItemDetailHost';
import { SelectionBar, selectionButton } from '../common/SelectionBar';
import { lookupQCode, type NexacroItemInfo } from '../../data/nexacroItems';
import { isSsoDataMode } from '../../data/dataMode';
import { useStoredItemStatus } from '../../hooks/useStoredItemStatus';
import { useViewState } from '../../hooks/useViewState';
import { verdictOf } from '../../utils/qcodeVerdict';
import { displayPrice } from '../../utils/displayPrice';
import { stampedFileName } from '../../utils/csv';
import { useDownloadTable } from '../../hooks/useDownloadTable';
import {
  SUGGESTION_DESC_FIRST,
  URGENCY_ORDER,
  matchesFind,
  sortSuggestions,
  suggestionsTable,
  type SuggestionRow,
  type SuggestionSortField,
} from '../../utils/suggestionList';
import type { ReplenishmentSuggestion, SuggestionUrgency } from '../../types/replenishment';
import { RuleDrawer } from './RuleDrawer';
import { SuggestionsTable } from './SuggestionsTable';

const EXPORT_COLUMNS = ['qcode', 'ruleCode', 'name', 'description', 'team', 'process', 'urgency', 'due', 'available', 'onOrder', 'qty', 'leadTime', 'price', 'amount'] as const;

/** `actionsSlot`: where the screen's tab line takes this tab's actions (else they sit above the card). */
export const SuggestionsTab: React.FC<{ onOpenCart: () => void; onOpenRules: () => void; actionsSlot?: HTMLElement | null }> = ({
  onOpenCart,
  onOpenRules,
  actionsSlot,
}) => {
  const { currentUser, setActiveView } = useProcurement();
  const can = usePermissions();
  const { suggestions, ruleById, addToCart, snooze, skipCycle, customNames, rules, upsertRules, leadTimeFor, teamName } = useReplenishment();
  const notify = useToast();
  const download = useDownloadTable();
  const { t } = useLanguage();
  const ssoMode = isSsoDataMode();
  const { statusByCode, error: statusError } = useStoredItemStatus(useMemo(() => suggestions.map((s) => s.purchaseCode), [suggestions]));
  const verdictFor = (item: NexacroItemInfo) => verdictOf(item, statusByCode[item.item_code], ssoMode);
  const [opened, setOpened] = useState<ItemOpen | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const [urgencyFilter, setUrgencyFilter] = useViewState<SuggestionUrgency | 'ALL'>('suggestions:urgency', 'ALL');
  const [find, setFind] = useViewState('suggestions:find', '');
  const [sort, setSort] = useViewState<SortState<SuggestionSortField>>('suggestions:sort', { field: null, direction: 'asc' });
  const [onlyMine, setOnlyMine] = useState(false);
  const [grouped, setGrouped] = useViewState('suggestions:grouped', true);
  const scopeFilter = useScopeFilter();
  const [hierarchyConfig, setHierarchyConfig] = usePersistentState<HierarchyConfig>(
    HIERARCHY_STORAGE_KEY,
    DEFAULT_HIERARCHY_CONFIG,
  );
  const teamFiltered = Boolean(scopeFilter.scope.team);
  const processFiltered = Boolean(scopeFilter.scope.process);
  const activeLevels = useMemo(
    () => effectiveHierarchyLevels(hierarchyConfig, { teamFiltered, processFiltered }),
    [hierarchyConfig, teamFiltered, processFiltered],
  );
  const [hideHandled, setHideHandled] = useState(true);
  const [qtyOverride, setQtyOverride] = useState<Record<string, number>>({});
  const [editRule, setEditRule] = useState<string | null>(null);

  const qtyFor = (s: ReplenishmentSuggestion) => qtyOverride[s.ruleId] ?? s.suggestedQty;

  // Rows the team / owner / handled filters and the find box leave; the chips count these.
  const visible = useMemo(() => {
    const rows: SuggestionRow[] = [];
    for (const s of suggestions) {
      if (onlyMine && ruleById.get(s.ruleId)?.ownerId !== currentUser.employeeId) continue;
      if (scopeFilter.scope.team && s.team !== scopeFilter.scope.team) continue;
      if (scopeFilter.scope.process && (ruleById.get(s.ruleId)?.processStep ?? s.processStep) !== scopeFilter.scope.process) continue;
      if (hideHandled && (s.inPrepList || s.hasOpenRequisition)) continue;
      const item = lookupQCode(s.purchaseCode);
      if (!item || !ruleById.get(s.ruleId)) continue;
      const row: SuggestionRow = {
        s,
        item,
        customName: customNames[s.purchaseCode] ?? '',
        price: displayPrice(item, statusByCode[item.item_code], ssoMode),
        qty: qtyOverride[s.ruleId] ?? s.suggestedQty,
        leadTime: item.lead_time_days ?? leadTimeFor(s.purchaseCode),
      };
      if (matchesFind(row, find)) rows.push(row);
    }
    return rows;
  }, [suggestions, onlyMine, scopeFilter.scope.team, scopeFilter.scope.process, hideHandled, ruleById, currentUser.employeeId, customNames, statusByCode, ssoMode, qtyOverride, leadTimeFor, find]);

  const shown = useMemo(
    () => sortSuggestions(urgencyFilter === 'ALL' ? visible : visible.filter((r) => r.s.urgency === urgencyFilter), sort),
    [visible, urgencyFilter, sort],
  );

  const chips = useMemo(() => {
    const cost = (u?: SuggestionUrgency) =>
      visible.filter((r) => !u || r.s.urgency === u).reduce((sum, r) => sum + (r.price ? r.price.usd * r.qty : 0), 0);
    const money = (n: number) => `≈ $${n.toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
    return [
      { id: 'ALL' as const, label: t('common.all'), count: visible.length, title: money(cost()) },
      ...URGENCY_ORDER.map((u) => ({
        id: u,
        label: t(`suggestions.urgency${u}`),
        count: visible.filter((r) => r.s.urgency === u).length,
        title: money(cost(u)),
      })),
    ];
  }, [visible, t]);

  const toggle = (ruleId: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(ruleId)) next.delete(ruleId);
      else next.add(ruleId);
      return next;
    });
  const selectedRows = shown.filter((r) => selected.has(r.s.ruleId)).map((r) => r.s);
  const snoozeAll = (list: ReplenishmentSuggestion[]) => {
    list.forEach((s) => snooze(s.ruleId, 7));
    notify(t('suggestions.snoozed', { code: list.map((s) => s.itemCode).join(', ') }));
  };

  const add = (list: ReplenishmentSuggestion[]) => {
    const entries = list
      .filter((s) => !s.inPrepList)
      .map((s) => ({
        itemCode: s.purchaseCode,
        quantity: qtyFor(s),
        source: s.triggers.includes('MIN_STOCK') ? ('MIN_STOCK' as const) : ('PERIODIC' as const),
        ruleId: s.ruleId,
        ruleCode: s.itemCode,
        team: s.team,
      }));
    const { added } = addToCart(entries);
    if (added.length) {
      notify(t('suggestions.addedToPrep', { count: added.length }), {
        action: { label: t('suggestions.open'), onClick: onOpenCart },
      });
    } else {
      notify(t('suggestions.alreadyInPrep'), { tone: 'warning' });
    }
  };

  if (rules.length === 0) {
    return (
      <div className="py-16 text-center text-xs text-slate-500 space-y-3 dark:text-slate-400">
        <Repeat className="w-8 h-8 mx-auto text-slate-300" />
        <p>{t('suggestions.noRules')}</p>
        <div className="flex justify-center gap-2">
          <button type="button" onClick={() => setActiveView('qcode-lookup')} className={buttonClass.secondary}>
            {t('suggestions.registerFromLookup')}
          </button>
          <button type="button" onClick={onOpenRules} className={buttonClass.primary}>
            <FileUp className="w-3.5 h-3.5" /> {t('suggestions.importRules')}
          </button>
        </div>
      </div>
    );
  }

  const dueList = visible.map((r) => r.s).filter((s) => s.urgency !== 'UPCOMING' && !s.inPrepList && !s.blocked);

  const exportShown = () => {
    const table = suggestionsTable(shown, {
      header: EXPORT_COLUMNS.map((k) => t(`suggestions.export.${k}`)),
      urgency: (u) => t(`suggestions.urgency${u}`),
      team: teamName,
    });
    const hints = Object.fromEntries((table[0] ?? []).map((h, i) => [i, `Suggestion field: ${h} (read-only).`]));
    download(stampedFileName('purchase_suggestions', 'xlsx'), table, 'Suggestions', { columnHints: true, hints, textCols: [0, 1] });
  };

  // The screen's actions sit on the tab line, as in Part lookup; the card below finds and filters.
  const actions = (
    <>
      <span className="text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">{t('suggestions.shown', { shown: shown.length, total: suggestions.length })}</span>
      <button
        type="button"
        onClick={exportShown}
        disabled={shown.length === 0}
        title={shown.length ? t('suggestions.exportTip') : t('common.exportEmpty')}
        className={`${buttonClass.secondary} whitespace-nowrap`}
      >
        <Download className="w-3.5 h-3.5" /> {t('common.export')}
      </button>
      {can.registerPurchases && (
        <button type="button" onClick={() => add(dueList)} disabled={dueList.length === 0} title={t('suggestions.addAllDueTip')} className={`${buttonClass.primary} whitespace-nowrap`}>
          <ShoppingCart className="w-3.5 h-3.5" /> {t('suggestions.addAllDue', { count: dueList.length })}
        </button>
      )}
    </>
  );

  return (
    <div className="space-y-3">
      {statusError && (
        <div role="alert" className="px-3 py-2 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
          {t('suggestions.statusLoadError', { error: statusError })}
        </div>
      )}

      {actionsSlot ? createPortal(actions, actionsSlot) : <div className="flex flex-wrap items-center justify-end gap-2 text-xs">{actions}</div>}
      <FilterBar>
        <div className="w-full sm:flex-1 sm:max-w-md min-w-[220px]">
          <FindInput
            value={find}
            onChange={setFind}
            clearLabel={t('qcode.clearSearch')}
            placeholder={t('qcode.searchPlaceholder')}
            aria-label={t('qcode.searchPlaceholder')}
          />
        </div>
        <ScopeFilter filter={scopeFilter} />
        <label className="inline-flex items-center gap-1.5 whitespace-nowrap text-slate-700 dark:text-slate-300" title={t('suggestions.onlyMineTip')}>
          <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} /> {t('suggestions.onlyMine')}
        </label>
        <label className="inline-flex items-center gap-1.5 whitespace-nowrap text-slate-700 dark:text-slate-300" title={t('suggestions.hideHandledTip')}>
          <input type="checkbox" checked={hideHandled} onChange={(e) => setHideHandled(e.target.checked)} /> {t('suggestions.hideHandled')}
        </label>
      </FilterBar>

      <div className="bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-sm overflow-hidden">
        <ChipStrip>
          <FilterChips chips={chips} active={urgencyFilter} onChange={setUrgencyFilter} ariaLabel={t('suggestions.colReason')} />
          <div className="ml-auto flex items-center gap-2">
            {grouped && (
              <HierarchyConfigPopover
                config={hierarchyConfig}
                onChange={setHierarchyConfig}
                teamFiltered={teamFiltered}
                processFiltered={processFiltered}
              />
            )}
            <OrgViewSwitch value={grouped ? 'tree' : 'table'} onChange={(v) => setGrouped(v === 'tree')} />
          </div>
        </ChipStrip>
        {shown.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
            <CheckCircle2 className="w-7 h-7 mx-auto text-emerald-400 mb-2" />
            {t(find.trim() ? 'suggestions.noMatch' : 'suggestions.nothingToBuy')}
          </div>
        ) : (
          <SuggestionsTable
            rows={shown}
            grouped={grouped}
            levels={activeLevels}
            sort={sort}
            onSort={(field) => setSort((cur) => nextSort(cur, field, SUGGESTION_DESC_FIRST.includes(field)))}
            selected={selected}
            onToggle={toggle}
            onToggleAll={() =>
              setSelected((prev) => (shown.every((r) => prev.has(r.s.ruleId)) ? new Set() : new Set(shown.map((r) => r.s.ruleId))))
            }
            statusFor={(code) => statusByCode[code]}
            ssoMode={ssoMode}
            verdictFor={verdictFor}
            onOpen={setOpened}
            onQty={(ruleId, qty) => setQtyOverride((p) => ({ ...p, [ruleId]: qty }))}
            onAdd={(s) => add([s])}
            onSnooze={(s) => snoozeAll([s])}
            onSkip={(s) => {
              const previous = ruleById.get(s.ruleId);
              skipCycle(s.ruleId);
              notify(t('suggestions.skipped', { code: s.itemCode }), previous ? { undo: () => upsertRules([previous]) } : undefined);
            }}
            onEditRule={setEditRule}
          />
        )}
      </div>

      {opened && <ItemDetailHost open={opened} statusFor={(code) => statusByCode[code]} verdict={verdictFor} onOpen={setOpened} />}
      {selectedRows.length > 0 && (
        <SelectionBar count={selectedRows.length} onClear={() => setSelected(new Set())}>
          {can.registerPurchases && (
            <button
              type="button"
              onClick={() => {
                add(selectedRows);
                setSelected(new Set());
              }}
              className={selectionButton.primary}
            >
              <ShoppingCart className="w-3.5 h-3.5" /> {t('suggestions.addToPrep')}
            </button>
          )}
          {can.editRules && (
            <button
              type="button"
              onClick={() => {
                snoozeAll(selectedRows);
                setSelected(new Set());
              }}
              className={selectionButton.secondary}
            >
              <AlarmClock className="w-3.5 h-3.5" /> {t('suggestions.snoozeTip')}
            </button>
          )}
        </SelectionBar>
      )}
      {editRule && <RuleDrawer key={editRule} ruleIds={[editRule]} onClose={() => setEditRule(null)} />}
    </div>
  );
};
