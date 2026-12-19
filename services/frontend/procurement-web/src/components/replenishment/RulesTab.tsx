import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePermissions } from '../../hooks/usePermissions';
import { Download, Edit3, FileDown, FileSpreadsheet, FileUp, Pause, Play, Plus, Repeat, Trash2 } from 'lucide-react';
import { MenuButton, type MenuItem } from '../common/MenuButton';
import { useProcurement } from '../../context/ProcurementContext';
import { useReplenishment } from '../../context/ReplenishmentContext';
import { useToast } from '../common/Toast';
import { buttonClass, inputClass } from '../common/Drawer';
import { lookupQCode, type NexacroItemInfo } from '../../data/nexacroItems';
import { isSsoDataMode } from '../../data/dataMode';
import { useLanguage } from '../../context/LanguageContext';
import { useStoredItemStatus } from '../../hooks/useStoredItemStatus';
import { verdictOf } from '../../utils/qcodeVerdict';
import { FindInput } from '../common/FindInput';
import { SortHeader, nextSort, type SortState } from '../common/SortHeader';
import { useViewState } from '../../hooks/useViewState';
import { RULE_CHIPS, matchesChip, sortRules, type RuleChip, type RuleRow, type RuleSortField } from '../../utils/ruleList';
import { FilterChips } from '../common/FilterChips';
import { Pager } from '../qcode/table/QCodeTable';
import { SelectionBar, selectionButton } from '../common/SelectionBar';
import { ItemDetailHost, type ItemOpen } from '../qcode/ItemDetailHost';
import { CodeCell, DescriptionCell } from '../qcode/table/QCodeCells';
import { GREY_CHIP } from '../qcode/ItemBadges';
import type { ReplenishmentRule } from '../../types/replenishment';
import { stampedFileName } from '../../utils/csv';
import { useDownloadTable } from '../../hooks/useDownloadTable';
import { RULE_TEMPLATE_LAYOUT, exportRulesTable, ruleSheetOptions, ruleTemplateTable, templateExample } from '../../utils/ruleImport';
import { useMasterData } from '../../context/MasterDataContext';
import { NewRuleDialog } from './NewRuleDialog';
import { periodicSchedule } from '../../utils/replenishment';
import { pooledStock } from '../../utils/substitutes';
import { minStockThreshold } from '../../utils/replenishment';
import { RuleDrawer } from './RuleDrawer';
import { RuleImportModal } from './RuleImportModal';
import { ReadOnlyNotice } from '../common/Tabs';
import {
  DEFAULT_HIERARCHY_CONFIG,
  HIERARCHY_STORAGE_KEY,
  buildHierarchyTree,
  effectiveHierarchyLevels,
  flattenHierarchy,
  formatAuditDateTime,
  resolveRuleHierarchy,
  type HierarchyConfig,
} from '../../utils/replenishmentGrouping';
import { HierarchyGroupRow } from './HierarchyGroupRow';
import { HierarchyConfigPopover } from './HierarchyConfigPopover';
import { OrgViewSwitch } from '../setup/organisation/orgUi';
import { ScopeFilter, useScopeFilter } from '../setup/ScopeFilter';
import { usePersistentState } from '../../hooks/usePersistentState';


type TypeFilter = 'ALL' | 'PERIODIC' | 'MIN_STOCK';

const StockBar: React.FC<{ available: number; min: number }> = ({ available, min }) => {
  const { t } = useLanguage();
  const pct = min > 0 ? Math.min(100, Math.round((available / min) * 100)) : 100;
  const color = available <= 0 ? 'bg-rose-500' : available < min ? 'bg-amber-500' : 'bg-emerald-500';
  return (
    <div className="flex items-center gap-2" title={t('rules.stockTitle', { available, min })}>
      <div className="w-16 h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
        <div className={`h-full ${color}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="font-mono tabular-nums whitespace-nowrap">
        {available} / {min}
      </span>
    </div>
  );
};

/** `actionsSlot`: where the screen's tab line takes this tab's actions (else they sit above the card). */
export const RulesTab: React.FC<{ actionsSlot?: HTMLElement | null }> = ({ actionsSlot }) => {
  const { currentUser, teamsList, currentTeam } = useProcurement();
  const { processes, emIndex, lines } = useMasterData();
  const canEdit = usePermissions().editRules;
  const { rules, groupByCode, customNames, setRulesPaused, removeRules, upsertRules, leadTimeFor, teamName } = useReplenishment();
  const notify = useToast();
  const download = useDownloadTable();
  const { t } = useLanguage();
  const ssoMode = isSsoDataMode();
  // The detail drawer shows the same verdict as Part lookup and Suggestions.
  const { statusByCode } = useStoredItemStatus(useMemo(() => rules.map((r) => r.itemCode), [rules]));
  const verdictFor = (item: NexacroItemInfo) => verdictOf(item, statusByCode[item.item_code], ssoMode);
  const [opened, setOpened] = useState<ItemOpen | null>(null);
  const [sort, setSort] = useViewState<SortState<RuleSortField>>('rules:sort', { field: null, direction: 'asc' });
  // Every rule column puts the most urgent first when sorted ascending, so none starts descending.
  const onSort = (field: RuleSortField) => setSort((cur) => nextSort(cur, field, false));

  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('ALL');
  const [chip, setChip] = useViewState<RuleChip>('rules:chip', 'ALL');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useViewState('rules:pageSize', 50);
  const [onlyMine, setOnlyMine] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const scopeFilter = useScopeFilter();
  const teamFilter = scopeFilter.scope.team || 'ALL';
  const processFilter = scopeFilter.scope.process || 'ALL';
  const [modelFilter, setModelFilter] = useState('ALL');
  const [machineFilter, setMachineFilter] = useState('ALL');
  const [grouped, setGrouped] = useViewState('rules:grouped', true);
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
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  /** Drawer target: new rules for codes, or existing rules by id. */
  const [drawer, setDrawer] = useState<{ codes?: string[]; ruleIds?: string[] } | null>(null);
  const [askCodes, setAskCodes] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const now = useMemo(() => new Date(), []);

  const hierarchyCtx = useMemo(
    () => ({ teamName, emIndex, lines, anyProcessLabel: t('rules.anyProcess'), unassignedLabel: '—' }),
    [teamName, emIndex, lines, t],
  );
  // Model production and machine of each rule (from the rule or its EM No), for the filters.
  const placeById = useMemo(() => {
    const out = new Map<string, { models: string[]; machine: string }>();
    rules.forEach((r) => {
      const path = resolveRuleHierarchy(r, { team: r.team, processStep: r.processStep }, hierarchyCtx);
      out.set(r.id, { models: path[2].split(', ').filter((m) => m !== '—'), machine: path[3] });
    });
    return out;
  }, [rules, hierarchyCtx]);
  const uniqueSorted = (values: Iterable<string>) => [...new Set(values)].filter((v) => v && v !== '—').sort();
  const processOptions = useMemo(() => uniqueSorted(rules.map((r) => r.processStep ?? '')), [rules]);
  const modelOptions = useMemo(() => uniqueSorted([...placeById.values()].flatMap((p) => p.models)), [placeById]);
  const machineOptions = useMemo(() => uniqueSorted([...placeById.values()].map((p) => p.machine)), [placeById]);

  // Rules the type / team / owner filters and the find box leave; the chips count these.
  const base = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rules
      .filter((r) => {
        if (typeFilter === 'PERIODIC' && !r.periodic) return false;
        if (typeFilter === 'MIN_STOCK' && r.minStock === undefined) return false;
        if (onlyMine && r.ownerId !== currentUser.employeeId) return false;
        if (teamFilter !== 'ALL' && r.team !== teamFilter) return false;
        if (processFilter !== 'ALL' && r.processStep !== processFilter) return false;
        if (modelFilter !== 'ALL' && !placeById.get(r.id)?.models.includes(modelFilter)) return false;
        if (machineFilter !== 'ALL' && placeById.get(r.id)?.machine !== machineFilter) return false;
        if (!q) return true;
        const item = lookupQCode(r.itemCode);
        return [r.itemCode, customNames[r.itemCode], item?.description, item?.model, r.ownerName, groupByCode.get(r.itemCode)?.name, teamName(r.team), r.processStep]
          .some((v) => v?.toLowerCase().includes(q));
      })
      .map((r): RuleRow => {
        const group = groupByCode.get(r.itemCode);
        return {
          rule: r,
          item: lookupQCode(r.itemCode),
          group,
          stock: pooledStock(r.itemCode, group, lookupQCode),
          threshold: minStockThreshold(r, rules),
          schedule: r.periodic ? periodicSchedule(r.periodic.lastOrderedAt, r.periodic.intervalDays, now) : null,
        };
      });
  }, [rules, query, typeFilter, onlyMine, teamFilter, processFilter, modelFilter, machineFilter, placeById, currentUser.employeeId, customNames, groupByCode, teamName, now]);
  const rows = useMemo(() => sortRules(base.filter((r) => matchesChip(r, chip)), sort), [base, chip, sort]);
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  // A filter that leaves fewer rows keeps the last page there is.
  const shownPage = Math.min(page, pageCount - 1);
  const pageRows = rows.slice(shownPage * pageSize, (shownPage + 1) * pageSize);

  const toggleGroup = (key: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  // When in Tree mode, automatically drop filtered Team/Process levels instead of shutting grouping off.
  const showGroups = grouped && activeLevels.length > 0;

  const displayItems = useMemo(() => {
    if (!showGroups) return pageRows.map((row) => ({ kind: 'row' as const, row }));
    const tree = buildHierarchyTree(
      pageRows,
      (r) => resolveRuleHierarchy(r.rule, { team: r.rule.team, processStep: r.rule.processStep }, hierarchyCtx),
      '—',
      activeLevels,
    );
    return flattenHierarchy(tree, collapsed);
  }, [showGroups, pageRows, hierarchyCtx, collapsed, activeLevels]);

  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.rule.id));
  const selectedRules = rules.filter((r) => selected.has(r.id));
  const toggle = (code: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });

  const removeWithUndo = (ids: string[]) => {
    const removed = rules.filter((r) => ids.includes(r.id));
    removeRules(ids);
    setSelected(new Set());
    notify(t('rules.deleted', { n: ids.length }), { undo: () => upsertRules(removed) });
  };

  const example = useMemo(() => templateExample(teamsList, processes, currentTeam), [teamsList, processes, currentTeam]);
  const sheetOptions = useMemo(() => {
    const hints = Object.fromEntries(RULE_TEMPLATE_LAYOUT.map((c, i) => [i, t(`ruleImport.col.${c.key}`)]));
    return ruleSheetOptions(example, t('ruleImport.sheetNotice'), hints);
  }, [example, t]);
  const ruleInfo = (r: ReplenishmentRule) => ({
    description: lookupQCode(r.itemCode)?.description,
    machine: placeById.get(r.id)?.machine,
  });

  const spreadsheetItems: MenuItem[] = [
    {
      id: 'export',
      label: t('setup.menu.export'),
      icon: <Download className="w-3.5 h-3.5" />,
      onSelect: () => download(stampedFileName('replenishment_rules', 'xlsx'), exportRulesTable(rules, leadTimeFor, (c) => customNames[c], ruleInfo), 'Rules', sheetOptions),
      disabled: rules.length === 0,
    },
    ...(canEdit
      ? [
          {
            id: 'template',
            label: t('setup.menu.template'),
            icon: <FileDown className="w-3.5 h-3.5" />,
            onSelect: () => download(stampedFileName('replenishment_rules_template', 'xlsx'), ruleTemplateTable(example), 'Rules', sheetOptions),
          },
          {
            id: 'import',
            label: t('setup.menu.import'),
            icon: <FileUp className="w-3.5 h-3.5" />,
            onSelect: () => setImportOpen(true),
          },
        ]
      : []),
  ];

  // The screen's actions sit on the tab line, as in Part lookup; the card below finds and filters.
  const actions = (
    <>
      <span className="text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">{t('rules.shown', { shown: rows.length, total: rules.length })}</span>
      <MenuButton label={t('setup.menu.excel')} icon={<FileSpreadsheet className="w-3.5 h-3.5" />} items={spreadsheetItems} />
      {canEdit && (
        <button type="button" onClick={() => setAskCodes(true)} className={`${buttonClass.primary} whitespace-nowrap`}>
          <Plus className="w-3.5 h-3.5" /> {t('rules.newRule')}
        </button>
      )}
    </>
  );

  return (
    <div className="space-y-3">
      {actionsSlot ? createPortal(actions, actionsSlot) : <div className="flex flex-wrap items-center justify-end gap-2 text-xs">{actions}</div>}
      <section className="bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 shadow-sm flex items-center gap-3 flex-wrap text-xs">
        <div className="w-full sm:flex-1 sm:max-w-md min-w-[220px]">
          <FindInput
            value={query}
            onChange={setQuery}
            placeholder={t('rules.findPlaceholder')}
            aria-label={t('rules.find')}
            clearLabel={t('qcode.clearSearch')}
          />
        </div>
        <ScopeFilter filter={scopeFilter} />
        <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as TypeFilter)} className={`${inputClass} !w-28`} aria-label={t('rules.typeFilter')}>
          <option value="ALL">{t('rules.allTypes')}</option>
          <option value="PERIODIC">{t('rules.periodic')}</option>
          <option value="MIN_STOCK">{t('rules.minStock')}</option>
        </select>
        {[
          { label: t('rules.modelFilter'), all: t('rules.allModels'), value: modelFilter, set: setModelFilter, options: modelOptions },
          { label: t('rules.machineFilter'), all: t('rules.allMachines'), value: machineFilter, set: setMachineFilter, options: machineOptions },
        ].map((f) => (
          <select key={f.label} value={f.value} onChange={(e) => f.set(e.target.value)} className={`${inputClass} !w-40`} aria-label={f.label}>
            <option value="ALL">{f.all}</option>
            {f.options.map((o) => (
              <option key={o} value={o}>{o}</option>
            ))}
          </select>
        ))}
        <label className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} /> {t('rules.mine')}
        </label>
      </section>

      {!canEdit && <ReadOnlyNotice>{t('rules.readOnly')}</ReadOnlyNotice>}

      {canEdit && selected.size > 0 && (
        <SelectionBar count={selected.size} onClear={() => setSelected(new Set())}>
          <button type="button" onClick={() => setDrawer({ ruleIds: [...selected] })} className={selectionButton.primary}>
            <Edit3 className="w-3.5 h-3.5" /> {t('rules.editTogether')}
          </button>
          {/* Only what applies: no Resume when nothing selected is paused, no Pause when all are. */}
          {selectedRules.some((r) => !r.paused) && (
            <button type="button" onClick={() => setRulesPaused([...selected], true)} className={selectionButton.secondary}>
              <Pause className="w-3.5 h-3.5" /> {t('rules.pause')}
            </button>
          )}
          {selectedRules.some((r) => r.paused) && (
            <button type="button" onClick={() => setRulesPaused([...selected], false)} className={selectionButton.secondary}>
              <Play className="w-3.5 h-3.5" /> {t('rules.resume')}
            </button>
          )}
          <button type="button" onClick={() => removeWithUndo([...selected])} className={selectionButton.danger}>
            <Trash2 className="w-3.5 h-3.5" /> {t('rules.delete')}
          </button>
        </SelectionBar>
      )}

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-surface dark:bg-slate-900 shadow-sm overflow-hidden">
        <div className="flex flex-wrap items-center gap-1.5 px-3 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 text-xs">
          <FilterChips
            ariaLabel={t('rules.chipsLabel')}
            chips={RULE_CHIPS.map((id) => ({ id, label: t(`rules.chip.${id}`), count: base.filter((r) => matchesChip(r, id)).length }))}
            active={chip}
            onChange={(id) => {
              setChip(id);
              setPage(0);
            }}
          />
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
        </div>
        <div className="overflow-x-auto">
        <table className="w-full table-fixed text-xs">
          <thead className="bg-slate-50 dark:bg-slate-800/60 text-[10px] uppercase tracking-wider whitespace-nowrap text-slate-500 text-left dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
            <tr>
              <th className="py-2.5 px-3 w-10">
                <input
                  type="checkbox"
                  disabled={!canEdit}
                  checked={allSelected}
                  onChange={() => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.rule.id)))}
                  aria-label={t('rules.selectAll')}
                />
              </th>
              <SortHeader field="code" label={t('rules.colCode')} sort={sort} onSort={onSort} className="w-36" />
              <th className="py-2.5 px-3">{t('qcode.colDescription', 'Description')}</th>
              <th className="py-2.5 px-3 w-40">{t('rules.colTeam')}</th>
              <SortHeader field="due" label={t('rules.colPeriodic')} sort={sort} onSort={onSort} className="w-44" title={t('rules.colPeriodicTip')} />
              <SortHeader field="stock" label={t('rules.colStock')} sort={sort} onSort={onSort} className="w-40" title={t('rules.colStockTip')} />
              <th className="py-2.5 px-3 w-16 text-right">{t('rules.colQty')}</th>
              <th className="py-2.5 px-3 w-16">{t('rules.colReason')}</th>
              <SortHeader field="owner" label={t('rules.colOwner')} sort={sort} onSort={onSort} className="w-40" />
              <th className="py-2.5 px-3 w-40">{t('rules.colUpdated')}</th>
              <th className="py-2.5 px-3 w-36">{t('rules.colGroup')}</th>
              <th className="py-2.5 px-3 w-28" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows.length === 0 && (
              <tr>
                <td colSpan={12} className="py-12 text-center text-slate-500 dark:text-slate-400">
                  <Repeat className="w-7 h-7 mx-auto text-slate-300 dark:text-slate-600 mb-2" />
                  {rules.length === 0 ? t('rules.emptyNone') : t('rules.emptyFiltered')}
                </td>
              </tr>
            )}
            {displayItems.map((entry) => {
              if (entry.kind === 'group') {
                return (
                  <HierarchyGroupRow
                    key={entry.node.key}
                    node={entry.node}
                    collapsed={entry.collapsed}
                    colSpan={12}
                    onToggle={toggleGroup}
                  />
                );
              }
              const { rule, item, group, stock, schedule, threshold } = entry.row;
              const registeredBy = rule.createdByName || rule.ownerName || '—';
              const registeredAt = formatAuditDateTime(rule.createdAt);
              const updatedBy = rule.updatedByName || rule.updatedBy || rule.ownerName || '—';
              const updatedAt = formatAuditDateTime(rule.updatedAt);
              return (
              <tr
                key={rule.id}
                aria-label={item ? t('suggestions.detailsOf', { code: rule.itemCode }) : undefined}
                onClick={item ? () => setOpened({ kind: 'detail', item, focusKey: Date.now() }) : undefined}
                className={item ? 'cursor-pointer hover:bg-slate-50/80 dark:hover:bg-slate-800/40' : ''}
              >
                <td className="py-2.5 px-3" onClick={(e) => e.stopPropagation()}>
                  <input
                    type="checkbox"
                    disabled={!canEdit}
                    checked={selected.has(rule.id)}
                    onChange={() => toggle(rule.id)}
                    aria-label={t('rules.selectRule', { code: rule.itemCode, team: teamName(rule.team) })}
                  />
                </td>
                {item ? (
                  <CodeCell item={item} hasDrawing={Boolean(item.image_url || item.fdm_url)} onPreview={() => setOpened({ kind: 'preview', item })}>
                    {rule.paused && <span className={`${GREY_CHIP} mt-0.5`}>{t('rules.paused')}</span>}
                  </CodeCell>
                ) : (
                  <td className="py-2.5 px-3">
                    <div className="font-mono font-bold text-slate-700 dark:text-slate-300">{rule.itemCode}</div>
                    {rule.paused && <span className={`${GREY_CHIP} mt-0.5`}>{t('rules.paused')}</span>}
                  </td>
                )}
                {item ? (
                  <DescriptionCell item={item} customName={customNames[rule.itemCode]} onEditName={() => setOpened({ kind: 'name', item })} />
                ) : (
                  <td className="py-2.5 px-3 text-slate-500 dark:text-slate-400">{t('rules.notInCatalog')}</td>
                )}
                <td className="py-2.5 px-3">
                  <div className="font-semibold truncate" title={teamName(rule.team)}>{teamName(rule.team)}</div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">{rule.processStep ?? t('rules.anyProcess')}</div>
                </td>
                <td className="py-2.5 px-3">
                  {rule.periodic && schedule ? (
                    <>
                      <div className="whitespace-nowrap">{t('rules.every', { n: rule.periodic.intervalDays })}</div>
                      <div
                        className={`font-semibold whitespace-nowrap tabular-nums ${
                          schedule.daysUntilDue <= 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : schedule.daysUntilDue <= rule.periodic.remindDays
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {t(schedule.daysUntilDue <= 0 ? 'rules.overdue' : 'rules.nextIn', {
                          n: Math.abs(schedule.daysUntilDue),
                          date: schedule.nextDueAt.slice(0, 10),
                        })}
                      </div>
                    </>
                  ) : (
                    <span className="text-slate-300 dark:text-slate-600">—</span>
                  )}
                </td>
                <td className="py-2.5 px-3">
                  {rule.minStock !== undefined ? (() => {
                    const mode = rule.minStockMode ?? 'OWN';
                    const refill = rule.targetStock !== undefined ? t('rules.refillTo', { n: rule.targetStock }) : '';
                    const note = [
                      t(`rules.minModeShort.${mode}`),
                      mode === 'POOLED' ? t('rules.teamShare', { n: rule.minStock }) : '',
                      refill,
                    ].filter(Boolean).join(' · ');
                    const full = [
                      t(`rules.minMode.${mode}`),
                      mode === 'POOLED' ? t('rules.thisTeamShare', { n: rule.minStock }) : '',
                      refill,
                    ].filter(Boolean).join(' · ');
                    return (
                      <>
                        <StockBar available={stock.available} min={threshold?.min ?? rule.minStock} />
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate" title={`${full}\n${t(`rules.minModeHint.${mode}`)}`}>
                          {note}
                        </div>
                      </>
                    );
                  })() : (
                    <span className="text-slate-300 dark:text-slate-600">—</span>
                  )}
                </td>
                <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                  {rule.orderQty} {item?.uom}
                </td>
                <td className="py-2.5 px-3 truncate" title={rule.demandType || undefined}>{rule.demandType || '—'}</td>
                <td className="py-2.5 px-3">
                  <div className="truncate" title={registeredBy}>{registeredBy}</div>
                  <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">{registeredAt}</div>
                </td>
                <td className="py-2.5 px-3">
                  <div className="truncate" title={updatedBy}>{updatedBy}</div>
                  <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">{updatedAt}</div>
                </td>
                <td className="py-2.5 px-3 truncate" title={group ? `${group.name} (${group.codes.length})` : undefined}>
                  {group ? `${group.name} (${group.codes.length})` : '—'}
                </td>
                <td className="py-2.5 px-3" onClick={(e) => e.stopPropagation()}>
                  {canEdit && <div className="flex justify-end gap-0.5">
                    <button type="button" onClick={() => setDrawer({ ruleIds: [rule.id] })} className={buttonClass.ghost} title={t('rules.edit')} aria-label={t('rules.edit')}>
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setRulesPaused([rule.id], !rule.paused)}
                      className={buttonClass.ghost}
                      title={rule.paused ? t('rules.resume') : t('rules.pause')}
                      aria-label={rule.paused ? t('rules.resume') : t('rules.pause')}
                    >
                      {rule.paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                    </button>
                    <button type="button" onClick={() => removeWithUndo([rule.id])} className={buttonClass.ghost} title={t('rules.delete')} aria-label={t('rules.delete')}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>}
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
        </div>
        {rows.length > 0 && (
          <Pager
            page={shownPage}
            pageCount={pageCount}
            pageSize={pageSize}
            total={rows.length}
            onPage={setPage}
            onPageSize={(n) => {
              setPageSize(n);
              setPage(0);
            }}
          />
        )}
      </section>

      {drawer && (
        <RuleDrawer
          key={(drawer.ruleIds ?? drawer.codes ?? []).join(',')}
          codes={drawer.codes}
          ruleIds={drawer.ruleIds}
          onClose={() => setDrawer(null)}
        />
      )}
      {importOpen && <RuleImportModal onClose={() => setImportOpen(false)} />}
      {askCodes && (
        <NewRuleDialog
          onClose={() => setAskCodes(false)}
          onNext={(codes) => {
            setAskCodes(false);
            setDrawer({ codes });
          }}
        />
      )}
      {opened && <ItemDetailHost open={opened} statusFor={(code) => statusByCode[code]} verdict={verdictFor} onOpen={setOpened} />}
    </div>
  );
};
