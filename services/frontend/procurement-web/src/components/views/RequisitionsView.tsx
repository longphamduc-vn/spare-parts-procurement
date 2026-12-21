import React, { useEffect, useMemo, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  PERSPECTIVE_TO_REQUISITIONS_TAB,
  REQUISITIONS_TAB_TO_PERSPECTIVE,
  requisitionsPath,
  requisitionsTabFromSlug,
} from '../../routes/config';
import { Calendar, ClipboardList, Download, FileSpreadsheet, FileText, ShieldCheck, Upload, UserCheck, Workflow, Zap } from 'lucide-react';
import { MenuButton, type MenuItem } from '../common/MenuButton';
import { useLanguage } from '../../context/LanguageContext';
import { useProcurement } from '../../context/ProcurementContext';
import { useMasterData } from '../../context/MasterDataContext';
import { useReplenishment } from '../../context/ReplenishmentContext';
import { usePermissions } from '../../hooks/usePermissions';
import { useOverdueByRequisition } from '../../hooks/useOverdue';
import { useViewState } from '../../hooks/useViewState';
import { useStoredItemStatus } from '../../hooks/useStoredItemStatus';
import { useRequisitionFilters } from '../../hooks/useRequisitionFilters';
import { useReviewBatch } from '../../hooks/useReviewBatch';
import { Tabs } from '../common/Tabs';
import { HierarchyToolbar, useLevelOptions, useTableHierarchy } from '../common/HierarchyPopover';
import { useToast } from '../common/Toast';
import { nextSort, type SortState } from '../common/SortHeader';
import { RequisitionDrawer, type DrawerTab } from '../requisitions/RequisitionDrawer';
import { RequisitionsFilterCard, ScopeChips } from '../requisitions/RequisitionsFilterCard';
import { RequisitionsTable, type TableEntry } from '../requisitions/RequisitionsTable';
import { ReassignDialog } from '../requisitions/ReassignDialog';
import { ReviewBatchBar } from '../requisitions/ReviewBatchBar';
import { CostFeedbackImportDialog } from '../requisitions/CostFeedbackImportDialog';
import { matchesPoCheck, type PoCheckFilter } from '../requisitions/poCheck';
import { stampedFileName } from '../../utils/csv';
import { useDownloadTable } from '../../hooks/useDownloadTable';
import { buildCostExportRows } from '../../utils/costFeedback';
import { QUOTE_EXCEL_HINTS, buildQuoteExportRows } from '../../utils/quoteExcel';
import { isQuoteOnly } from '../../utils/requisitionPurpose';
import { money, sortRequisitions, type Perspective, type RequisitionSortField } from '../requisitions/requisitionList';
import { ItemDetailHost, type ItemOpen } from '../qcode/ItemDetailHost';
import { LeaderSessionPanel } from '../progress/LeaderSessionPanel';
import { LecOverview } from '../progress/LecOverview';
import { AppraisalGrid, type AppraisalDraftPatch } from '../progress/AppraisalGrid';
import { RequestListDialog } from '../progress/CodeIssuePanel';
import { isSsoDataMode } from '../../data/dataMode';
import { lookupQCode, type NexacroItemInfo } from '../../data/nexacroItems';
import { verdictOf } from '../../utils/qcodeVerdict';
import { leaderQueue, overReasonOptions } from '../../utils/leaderReview';
import { isOpenForReview } from '../../utils/review';
import { substituteOptions } from '../../utils/substitutes';
import { fulfilmentOptions } from '../../utils/fulfilment';
import { isAnyProcess } from '../../utils/masterData';
import { usedGroups } from '../../utils/reasonGroups';
import { codeGroups } from '../../utils/lecCheck';
import type { ProcessType, RequisitionItem } from '../../types';
import type { RequisitionsLink } from '../../utils/dashboard';

/** (Review queue) Requisitions workbench for LEC and progress by process for everyone. */
export const RequisitionsView: React.FC = () => {
  const { t } = useLanguage();
  const { requisitions, currentRole, currentUser, currentProcess, demandReasons, reviewRequisition, updateRequisition } = useProcurement();
  const allProcesses: ProcessType[] = useMasterData().activeProcessCodes;
  const { groupByCode, leadTimeFor } = useReplenishment();
  const notify = useToast();

  // Only LEC and admin decide; auditors and requestors see the same list read-only.
  const canReview = usePermissions().reviewRequisitions;
  const actor = { employeeId: currentUser.employeeId, name: currentUser.name, role: currentRole };
  const navigate = useNavigate();
  const location = useLocation();
  const { tab: tabSlug } = useParams<{ tab?: string }>();
  const urlTab = requisitionsTabFromSlug(tabSlug);
  const urlPerspective = urlTab ? REQUISITIONS_TAB_TO_PERSPECTIVE[urlTab] : undefined;

  // A dashboard link opens a given tab (and status chip) through the router state.
  const link = (location.state ?? null) as RequisitionsLink | null;

  // In the monthly appraisal list: passed the LEC check, waiting for the leader review.
  const appraisalQueue = useMemo(() => leaderQueue(requisitions), [requisitions]);
  const appraisalIds = useMemo(() => new Set(appraisalQueue.map((r) => r.id)), [appraisalQueue]);
  // Live unsaved edits from AppraisalGrid so the matrix & SG overview update in real time.
  const [prepDrafts, setPrepDrafts] = useState<Record<string, AppraisalDraftPatch>>({});
  const handlePrepDrafts = (next: Record<string, AppraisalDraftPatch>) =>
    setPrepDrafts((prev) => (Object.keys(prev).length === 0 && Object.keys(next).length === 0 ? prev : next));
  const liveAppraisalQueue = useMemo(
    () =>
      Object.keys(prepDrafts).length === 0
        ? appraisalQueue
        : appraisalQueue.map((r) => (prepDrafts[r.code] ? { ...r, ...prepDrafts[r.code] } : r)),
    [appraisalQueue, prepDrafts],
  );
  // LEC's groups have no list beforehand: the ones in use on the requisitions, offered for reuse.
  const reasonGroups = useMemo(() => usedGroups(requisitions), [requisitions]);

  // The drawing and rename boxes are Part lookup's own, with the same verdict.
  const ssoMode = isSsoDataMode();
  const allItemCodes = useMemo(() => [...new Set(requisitions.map((r) => r.itemCode).filter((c): c is string => Boolean(c)))], [requisitions]);
  const { statusByCode } = useStoredItemStatus(allItemCodes);
  const stopReasonOf = (code?: string) => {
    const key = (code ?? '').trim().toUpperCase();
    if (!key) return '';
    const item = lookupQCode(key);
    return statusByCode[key]?.stop_po_reason || item?.stop_po_detail_reason || item?.stop_po_reason_category || '';
  };

  const f = useRequisitionFilters(requisitions, appraisalIds, {
    link,
    canReview,
    defaultProcess: currentProcess || allProcesses[0] || '',
    stopReasonOf,
  });
  const { perspective, filteredItems, scopedItems, isCheck, isPrep, groupIssue, engineerProcess } = f;
  const { setPerspective: setFilterPerspective } = f;

  useEffect(() => {
    if (urlPerspective && urlPerspective !== perspective) {
      setFilterPerspective(urlPerspective);
    } else if (!tabSlug) {
      navigate(requisitionsPath(PERSPECTIVE_TO_REQUISITIONS_TAB[perspective]), {
        replace: true,
        state: location.state,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlPerspective, tabSlug, perspective, navigate, location.state]);
  const [selectedReqId, setSelectedReqId] = useState<string | null>(null);
  const [costImportOpen, setCostImportOpen] = useState(false);
  const [poCheckFilter, setPoCheckFilter] = useState<PoCheckFilter>('ALL');
  const downloadTable = useDownloadTable();
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('REVIEW');
  const [openedItem, setOpenedItem] = useState<ItemOpen | null>(null);

  const verdictFor = (item: NexacroItemInfo) => verdictOf(item, statusByCode[item.item_code], ssoMode);
  const overdue = useOverdueByRequisition();

  // Tab counts cover every requisition (they define the scope); everything below the tabs counts the scope.
  const processItemsCount = requisitions.filter((r) => isAnyProcess(engineerProcess) || r.processStep === engineerProcess || isAnyProcess(r.processStep)).length;
  const openCount = requisitions.filter((r) => isOpenForReview(r.status) && !appraisalIds.has(r.id)).length;
  const monthlyAppraisalCount = requisitions.filter((r) => r.monthlyAppraisal).length;
  const poRequestCount = requisitions.filter((r) => r.status === 'APPROVED' && !r.systemRequested).length;
  const leaderQueueCount = appraisalQueue.length;

  // Sorting by a column title; the LEC groups by code keep their own order.
  const [sort, setSort] = useViewState<SortState<RequisitionSortField>>('review:sort', { field: null, direction: 'asc' });
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const hierarchy = useTableHierarchy<'team' | 'process' | 'status' | 'requestor'>(
    'requisitions:hierarchy',
    ['team', 'process', 'status', 'requestor'],
    ['team', 'process'],
    'table',
  );
  const hierarchyOptions = useLevelOptions(['team', 'process', 'status', 'requestor'] as const);
  const toggleSection = (key: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const onSort = (field: RequisitionSortField) => setSort((cur) => nextSort(cur, field, field === 'qty' || field === 'amount'));
  const poFiltered =
    perspective === 'PO_REQUEST' && poCheckFilter !== 'ALL'
      ? filteredItems.filter((r) => matchesPoCheck(r, statusByCode[(r.itemCode ?? '').trim().toUpperCase()], poCheckFilter))
      : filteredItems;
  const shownItems = groupIssue ? poFiltered : sortRequisitions(poFiltered, sort);
  const sumAmount = (items: readonly RequisitionItem[]) =>
    items.reduce((sum, r) => sum + (r.estimatedPrice > 0 ? r.estimatedPrice * (r.approvedQuantity ?? r.quantity) : 0), 0);
  // A code with one requisition has no header. Requests go out by list mail from the batch bar.
  const tableEntries: TableEntry[] =
    !groupIssue && hierarchy.isTree
      ? (() => {
          const items = hierarchy.buildItems(shownItems, (r, lvl) => {
            if (lvl === 'team') return r.department?.trim() || '—';
            if (lvl === 'process') return r.processStep?.trim() || '—';
            if (lvl === 'status') return r.status || '—';
            return r.requestorName ?? r.requestedBy ?? '—';
          });
          return items.map((item): TableEntry => {
            if (item.kind === 'group') {
              const segLabel = item.node.segments.map((s) => s.label).join(' › ');
              return {
                kind: 'section',
                key: item.node.key,
                label: segLabel,
                count: item.node.count,
                amount: 0,
                level: item.node.depth === 0 ? 0 : 1,
                expanded: !item.collapsed,
              };
            }
            return { kind: 'req', req: item.row };
          });
        })()
      : f.groupBy === 'TEAM_PROCESS'
      ? (() => {
          const teams = new Map<string, RequisitionItem[]>();
          for (const r of shownItems) {
            const tk = r.department?.trim() || '—';
            const list = teams.get(tk);
            if (list) list.push(r);
            else teams.set(tk, [r]);
          }
          return [...teams.entries()]
            .sort(([a], [b]) => a.localeCompare(b))
            .flatMap(([team, teamItems]): TableEntry[] => {
              const tKey = `team:${team}`;
              const tOpen = !collapsed.has(tKey);
              const header: TableEntry = { kind: 'section', key: tKey, label: team, count: teamItems.length, amount: sumAmount(teamItems), level: 0, expanded: tOpen };
              if (!tOpen) return [header];
              const procs = new Map<string, RequisitionItem[]>();
              for (const r of teamItems) {
                const pk = r.processStep?.trim() || '—';
                const list = procs.get(pk);
                if (list) list.push(r);
                else procs.set(pk, [r]);
              }
              return [
                header,
                ...[...procs.entries()]
                  .sort(([a], [b]) => a.localeCompare(b))
                  .flatMap(([proc, procItems]): TableEntry[] => {
                    const pKey = `tp:${team}|${proc}`;
                    const pOpen = !collapsed.has(pKey);
                    const pHeader: TableEntry = { kind: 'section', key: pKey, label: proc, count: procItems.length, amount: sumAmount(procItems), level: 1, expanded: pOpen };
                    return pOpen ? [pHeader, ...procItems.map((req) => ({ kind: 'req' as const, req }))] : [pHeader];
                  }),
              ];
            });
        })()
      : f.groupBy === 'TEAM' || f.groupBy === 'PROCESS'
        ? (() => {
            const buckets = new Map<string, RequisitionItem[]>();
            for (const r of shownItems) {
              const k = (f.groupBy === 'TEAM' ? r.department : r.processStep)?.trim() || '—';
              const list = buckets.get(k);
              if (list) list.push(r);
              else buckets.set(k, [r]);
            }
            return [...buckets.entries()]
              .sort(([a], [b]) => a.localeCompare(b))
              .flatMap(([key, items]): TableEntry[] => {
                const sKey = `${f.groupBy.toLowerCase()}:${key}`;
                const open = !collapsed.has(sKey);
                const header: TableEntry = { kind: 'section', key: sKey, label: key, count: items.length, amount: sumAmount(items), level: 0, expanded: open };
                return open ? [header, ...items.map((req) => ({ kind: 'req' as const, req }))] : [header];
              });
          })()
        : groupIssue
          ? codeGroups(filteredItems, groupIssue).flatMap((group): TableEntry[] =>
              group.reqs.length > 1
                ? [{ kind: 'group', group, issue: groupIssue }, ...filteredItems.filter((r) => group.reqs.includes(r)).map((req) => ({ kind: 'req' as const, req }))]
                : [{ kind: 'req', req: group.reqs[0] }],
            )
          : shownItems.map((req) => ({ kind: 'req' as const, req }));

  const orderedItems = useMemo(
    () => tableEntries.filter((e): e is { kind: 'req'; req: RequisitionItem } => e.kind === 'req').map((e) => e.req),
    [tableEntries],
  );
  // Selection and batch actions cover only the rows the table shows (PO check chip, open sections).
  const b = useReviewBatch(orderedItems, groupIssue, actor, reasonGroups);
  const { clearSelection } = b.selection;
  const setPerspective = (p: Perspective) => {
    f.setPerspective(p);
    clearSelection();
    navigate(requisitionsPath(PERSPECTIVE_TO_REQUISITIONS_TAB[p]));
  };
  // Request PO: a PO request goes out only for the selected rows whose EMS check is OK.
  const poCheckOk = (r: RequisitionItem) => matchesPoCheck(r, statusByCode[(r.itemCode ?? '').trim().toUpperCase()], 'OK');
  const poReady = perspective === 'PO_REQUEST' ? b.batch.forPoRequest.filter(poCheckOk) : b.batch.forPoRequest;
  const selectedReq = requisitions.find((r) => r.id === selectedReqId) ?? null;
  const selectedItem = selectedReq?.itemCode ? lookupQCode(selectedReq.itemCode) : null;
  const selectedIndex = selectedReq ? orderedItems.findIndex((r) => r.id === selectedReq.id) : -1;
  const { selectedVisible } = b.selection;

  if (tabSlug && !urlTab) {
    return <Navigate to={requisitionsPath(PERSPECTIVE_TO_REQUISITIONS_TAB[perspective])} replace />;
  }

  return (
    <div className="space-y-4 w-full max-w-full overflow-x-clip">
      <Tabs<Perspective>
        ariaLabel={t('requisitions.perspectives')}
        active={perspective}
        onChange={setPerspective}
        showZeroCount
        actions={
          perspective !== 'LEADER_SESSION' && (
            <div className="flex items-center gap-2">
              {perspective === 'ALL' && filteredItems.some(isQuoteOnly) && (
                <button
                  type="button"
                  onClick={() =>
                    downloadTable(
                      stampedFileName('quote_only_rfq', 'xlsx'),
                      buildQuoteExportRows(filteredItems),
                      'Quotes',
                      { columnHints: true, hints: QUOTE_EXCEL_HINTS, textCols: [0, 1] },
                    )
                  }
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" /> {t('quoteOnly.exportQuotes')}
                </button>
              )}
              {perspective === 'APPRAISAL' && (
                <MenuButton
                  label={t('setup.menu.excel')}
                  icon={<FileSpreadsheet className="w-3.5 h-3.5" />}
                  items={[
                    {
                      id: 'export',
                      label: t('setup.menu.export'),
                      title: t('reviewList.costExchange.exportBtn'),
                      icon: <Download className="w-3.5 h-3.5" />,
                      disabled: filteredItems.length === 0,
                      onSelect: () => {
                        const table = buildCostExportRows(filteredItems);
                        const editable = new Set(['Cost Decision', 'Agreed Unit Price', 'Cost Reviewer', 'Cost Feedback']);
                        const hints = Object.fromEntries(
                          (table[0] ?? []).map((h, i) => [i, editable.has(String(h)) ? `Editable: ${h}.` : `Read-only (${h}).`]),
                        );
                        downloadTable(stampedFileName('appraisal_for_cost', 'xlsx'), table, 'CostAppraisal', { columnHints: true, hints, textCols: [0] });
                      },
                    },
                    ...(canReview
                      ? [
                          {
                            id: 'import',
                            label: t('setup.menu.import'),
                            title: t('reviewList.costExchange.importBtn'),
                            icon: <Upload className="w-3.5 h-3.5" />,
                            onSelect: () => setCostImportOpen(true),
                          } satisfies MenuItem,
                        ]
                      : []),
                  ]}
                />
              )}
              <span className="text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
                {t('reviewList.shown', { shown: filteredItems.length, total: scopedItems.length })}
              </span>
            </div>
          )
        }
        tabs={[
          { id: 'MY_PROCESS', label: t('requisitions.tabMyProcess', { process: isAnyProcess(engineerProcess) ? t('common.all') : engineerProcess }), count: processItemsCount, icon: <Workflow className="w-3.5 h-3.5" /> },
          { id: 'LEC_WORKBENCH', label: t('requisitions.tabPreCheck'), count: openCount, icon: <ShieldCheck className="w-3.5 h-3.5" /> },
          { id: 'APPRAISAL_PREP', label: t('requisitions.tabAppraisalPrep'), count: leaderQueueCount, icon: <ClipboardList className="w-3.5 h-3.5" /> },
          { id: 'LEADER_SESSION', label: t('requisitions.tabLeaderReview'), count: leaderQueueCount, icon: <UserCheck className="w-3.5 h-3.5" /> },
          { id: 'APPRAISAL', label: t('requisitions.tabMonthly'), count: monthlyAppraisalCount, icon: <Calendar className="w-3.5 h-3.5" /> },
          { id: 'PO_REQUEST', label: t('requisitions.tabPoRequest'), count: poRequestCount, icon: <Zap className="w-3.5 h-3.5" /> },
          { id: 'ALL', label: t('common.all'), count: requisitions.length, icon: <FileText className="w-3.5 h-3.5" /> },
        ]}
      />
      {perspective === 'LEADER_SESSION' && <LeaderSessionPanel />}

      {perspective !== 'LEADER_SESSION' && (
        <div className="space-y-3">
          {perspective === 'APPRAISAL_PREP' && canReview && (
            <LecOverview
              queue={liveAppraisalQueue}
              process={f.lecProcess}
              onProcess={(p) => {
                f.setLecProcess(p);
                clearSelection();
              }}
              reason={f.groupFilter}
              onOpen={(r) => setSelectedReqId(r.id)}
              onReason={(r) => {
                f.setGroupFilter(r);
                clearSelection();
              }}
              viewToggle={
                f.prepView === 'GRID' ? (
                  <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden text-[11px] font-semibold" role="group" aria-label={t('reviewList.prepView')}>
                    {(['GRID', 'LIST'] as const).map((v) => (
                      <button
                        key={v}
                        type="button"
                        aria-pressed={f.prepView === v}
                        onClick={() => f.setPrepView(v)}
                        className={`px-2.5 py-1 ${f.prepView === v ? 'bg-blue-600 text-white' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'}`}
                      >
                        {v === 'GRID' ? t('reviewList.viewGrid') : t('reviewList.viewList')}
                      </button>
                    ))}
                  </div>
                ) : undefined
              }
            />
          )}
          {!(perspective === 'APPRAISAL_PREP' && canReview && f.prepView === 'GRID') && (
            <RequisitionsFilterCard f={f} canReview={canReview} overdue={overdue} onClear={clearSelection} />
          )}
          {perspective === 'APPRAISAL_PREP' && canReview && f.prepView === 'GRID' ? (
            <AppraisalGrid
              reqs={f.prepGridItems}
              reasons={demandReasons}
              groups={reasonGroups}
              review={reviewRequisition}
              canEdit={canReview}
              onDraftChange={handlePrepDrafts}
              onOpen={(req) => {
                setSelectedReqId(selectedReqId === req.id ? null : req.id);
                setDrawerTab('REVIEW');
              }}
            />
          ) : (
            <RequisitionsTable
              entries={tableEntries}
              mode={{ canReview, isCheck, isPrep, groupIssue }}
              sort={sort}
              onSort={onSort}
              selection={{ ids: b.selection.selectedReqIds, allVisible: b.selection.allVisibleSelected, toggleAll: b.selection.toggleAll, toggle: b.selection.toggleOne }}
              openId={selectedReqId}
              overdue={overdue}
              chips={
                <>
                  {perspective === 'PO_REQUEST' ? (
                    <ScopeChips
                      f={f}
                      onClear={clearSelection}
                      poExtra={{
                        active:
                          poCheckFilter === 'DISUSE' || poCheckFilter === 'TRANSFER' || poCheckFilter === 'PO_OPT' || poCheckFilter === 'UNCHECKED'
                            ? poCheckFilter
                            : 'NONE',
                        counts: {
                          DISUSE: scopedItems.filter((r) => matchesPoCheck(r, statusByCode[(r.itemCode ?? '').trim().toUpperCase()], 'DISUSE')).length,
                          TRANSFER: scopedItems.filter((r) => matchesPoCheck(r, statusByCode[(r.itemCode ?? '').trim().toUpperCase()], 'TRANSFER')).length,
                          PO_OPT: scopedItems.filter((r) => matchesPoCheck(r, statusByCode[(r.itemCode ?? '').trim().toUpperCase()], 'PO_OPT')).length,
                          UNCHECKED: scopedItems.filter((r) => matchesPoCheck(r, statusByCode[(r.itemCode ?? '').trim().toUpperCase()], 'UNCHECKED')).length,
                        },
                        onChange: (id) => setPoCheckFilter(id === 'NONE' ? 'ALL' : id),
                      }}
                    />
                  ) : (
                    <ScopeChips f={f} onClear={clearSelection} />
                  )}
                  {!groupIssue && (
                    <HierarchyToolbar
                      levels={hierarchyOptions}
                      config={hierarchy.config}
                      onChange={hierarchy.setConfig}
                      onReset={hierarchy.resetConfig}
                      view={hierarchy.view}
                      onViewChange={hierarchy.setView}
                    />
                  )}
                </>
              }
              stopReasonOf={stopReasonOf}
              hideTeam={f.groupBy === 'TEAM' || f.groupBy === 'TEAM_PROCESS'}
              onToggleSection={hierarchy.isTree && !groupIssue ? hierarchy.toggleGroup : toggleSection}
              onOpen={(req) => {
                setSelectedReqId(selectedReqId === req.id ? null : req.id);
                setDrawerTab('REVIEW');
              }}
              onOpenItem={setOpenedItem}
            />
          )}
        </div>
      )}

      {/* Side drawer next to the list: the review flow is the same as in Progress tracking */}
      {selectedReq && perspective !== 'LEADER_SESSION' && (
        <RequisitionDrawer
          req={selectedReq}
          tab={drawerTab}
          onTab={setDrawerTab}
          onClose={() => setSelectedReqId(null)}
          position={selectedIndex < 0 ? undefined : { index: selectedIndex, total: orderedItems.length }}
          onStep={(delta) => {
            const next = orderedItems[selectedIndex + delta];
            if (next) setSelectedReqId(next.id);
          }}
          canChooseOption={canReview && (isOpenForReview(selectedReq.status) || selectedReq.status === 'APPROVED') && !selectedReq.systemRequested}
          options={fulfilmentOptions(
            selectedReq,
            selectedItem,
            selectedItem ? substituteOptions(selectedItem, groupByCode.get(selectedItem.item_code), lookupQCode) : [],
            selectedReq.itemCode ? leadTimeFor(selectedReq.itemCode) : undefined,
          )}
          onChooseOption={(o) => {
            updateRequisition(selectedReq.id, { procurementStrategy: o.id, costSavingUSD: o.savings });
            notify(t(o.savings > 0 ? 'reviewList.toast.optionSaves' : 'reviewList.toast.optionChosen', { code: selectedReq.code, option: o.name, amount: money(o.savings) }));
          }}
        />
      )}

      {/* Batch bar (LEC / admin) */}
      {canReview && selectedVisible.length > 0 && (
        <ReviewBatchBar
          count={selectedVisible.length}
          batch={b.batch}
          groupIssue={groupIssue}
          isCheck={isCheck}
          isPrep={isPrep}
          isAppraisal={perspective === 'APPRAISAL'}
          isPoRequest={perspective === 'PO_REQUEST'}
          poCheckFilter={poCheckFilter}
          poReadyCount={perspective === 'PO_REQUEST' ? poReady.length : undefined}
          onExportSelectedCost={() => {
            const table = buildCostExportRows(selectedVisible);
            const editable = new Set(['Cost Decision', 'Agreed Unit Price', 'Cost Reviewer', 'Cost Feedback']);
            const hints = Object.fromEntries(
              (table[0] ?? []).map((h, i) => [i, editable.has(String(h)) ? `Editable: ${h}.` : `Read-only (${h}).`]),
            );
            downloadTable(stampedFileName('appraisal_for_cost', 'xlsx'), table, 'CostAppraisal', { columnHints: true, hints, textCols: [0] });
          }}
          confirmApprove={b.confirmApprove}
          onConfirmApprove={b.setConfirmApprove}
          onApprove={b.handlers.handleApprove}
          onRequest={b.setRequestMode}
          onEmsRequest={b.handlers.handleEmsRequest}
          onCheckEms={() => void b.handlers.handleCheckEms()}
          checkingEms={b.checkingEms}
          onReassign={() => b.reassign.setOpen(true)}
          onPoRequest={() => b.handlers.handleSystemRequest(poReady)}
          onNotify={b.handlers.handleSendEmail}
          onBackToRegistration={b.handlers.handleBackToRegistration}
          overReason={b.batchOverReason}
          onOverReason={b.setBatchOverReason}
          overReasons={overReasonOptions(requisitions)}
          onMarkOver={b.handlers.handleMarkOver}
          reasonGroup={b.batchReason}
          onReasonGroup={b.setBatchReason}
          reasonGroups={reasonGroups}
          onReclassify={b.handlers.handleReclassify}
          onClear={clearSelection}
        />
      )}

      {openedItem && <ItemDetailHost open={openedItem} statusFor={(code) => statusByCode[code]} verdict={verdictFor} onOpen={setOpenedItem} />}

      {b.requestMode && (
        <RequestListDialog mode={b.requestMode} reqs={b.requestReqs[b.requestMode]} lecName={currentUser.name} stopReasonOf={stopReasonOf} apply={b.applyToGroup} onClose={() => b.setRequestMode(null)} />
      )}

      {b.reassign.open && (
        <ReassignDialog
          count={b.batch.forReassign.length}
          reviewerId={b.reassign.reviewerId}
          onReviewer={b.reassign.setReviewerId}
          onSubmit={b.reassign.submit}
          onClose={() => b.reassign.setOpen(false)}
        />
      )}
      {costImportOpen && (
        <CostFeedbackImportDialog
          requisitions={requisitions}
          onReview={reviewRequisition}
          onClose={() => setCostImportOpen(false)}
        />
      )}
    </div>
  );
};
