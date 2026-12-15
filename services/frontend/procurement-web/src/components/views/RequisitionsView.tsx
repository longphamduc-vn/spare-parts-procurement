import React, { useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Calendar, FileText, ShieldCheck, UserCheck, Workflow, ClipboardList } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useProcurement } from '../../context/ProcurementContext';
import { useMasterData } from '../../context/MasterDataContext';
import { useReplenishment } from '../../context/ReplenishmentContext';
import { usePermissions } from '../../hooks/usePermissions';
import { useOverdueByRequisition } from '../../hooks/useOverdue';
import { useViewState } from '../../hooks/useViewState';
import { useStoredItemStatus } from '../../hooks/useStoredItemStatus';
import { useEmsAssignment } from '../../hooks/useEmsAssignment';
import { useRequisitionFilters } from '../../hooks/useRequisitionFilters';
import { useReviewBatch } from '../../hooks/useReviewBatch';
import { Tabs } from '../common/Tabs';
import { useToast } from '../common/Toast';
import { nextSort, type SortState } from '../common/SortHeader';
import { RequisitionDrawer, type DrawerTab } from '../requisitions/RequisitionDrawer';
import { RequisitionsFilterCard, ScopeChips } from '../requisitions/RequisitionsFilterCard';
import { RequisitionsTable, type TableEntry } from '../requisitions/RequisitionsTable';
import { ReassignDialog } from '../requisitions/ReassignDialog';
import { ReviewBatchBar } from '../requisitions/ReviewBatchBar';
import { money, sortRequisitions, type Perspective, type RequisitionSortField } from '../requisitions/requisitionList';
import { ItemDetailHost, type ItemOpen } from '../qcode/ItemDetailHost';
import { LeaderSessionPanel } from '../progress/LeaderSessionPanel';
import { LecOverview } from '../progress/LecOverview';
import { AppraisalGrid } from '../progress/AppraisalGrid';
import { RequestListDialog } from '../progress/CodeIssuePanel';
import { EmsAssignBadge } from '../progress/EmsAssignBadge';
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
  // A dashboard link opens a given tab (and status chip) through the router state.
  const link = (useLocation().state ?? null) as RequisitionsLink | null;

  // In the monthly appraisal list: passed the LEC check, waiting for the leader review.
  const appraisalQueue = useMemo(() => leaderQueue(requisitions), [requisitions]);
  const appraisalIds = useMemo(() => new Set(appraisalQueue.map((r) => r.id)), [appraisalQueue]);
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
    defaultProcess: currentProcess || allProcesses[0] || 'PE',
    stopReasonOf,
  });
  const { perspective, filteredItems, scopedItems, isCheck, isPrep, groupIssue, engineerProcess } = f;
  const b = useReviewBatch(filteredItems, groupIssue, actor, reasonGroups);
  const { clearSelection } = b.selection;
  const [selectedReqId, setSelectedReqId] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('REVIEW');
  const [openedItem, setOpenedItem] = useState<ItemOpen | null>(null);

  const setPerspective = (p: Perspective) => {
    f.setPerspective(p);
    clearSelection();
  };

  // Codes without a price (UP005) in the list: EMS tells at once whether a purchaser is assigned.
  const up005Code = (r: RequisitionItem) => {
    const code = (r.itemCode ?? r.code).trim().toUpperCase();
    return lookupQCode(code)?.unit_price_status_code === 'UP005' ? code : '';
  };
  const up005Codes = useMemo(() => [...new Set(filteredItems.map(up005Code).filter(Boolean))], [filteredItems]);
  const emsAssign = useEmsAssignment(up005Codes);
  const verdictFor = (item: NexacroItemInfo) => verdictOf(item, statusByCode[item.item_code], ssoMode);
  const overdue = useOverdueByRequisition();

  // Tab counts cover every requisition (they define the scope); everything below the tabs counts the scope.
  const processItemsCount = requisitions.filter((r) => isAnyProcess(engineerProcess) || r.processStep === engineerProcess || isAnyProcess(r.processStep)).length;
  const openCount = requisitions.filter((r) => isOpenForReview(r.status) && !appraisalIds.has(r.id)).length;
  const monthlyAppraisalCount = requisitions.filter((r) => r.monthlyAppraisal).length;
  const leaderQueueCount = appraisalQueue.length;

  // Sorting by a column title; the LEC groups by code keep their own order.
  const [sort, setSort] = useViewState<SortState<RequisitionSortField>>('review:sort', { field: null, direction: 'asc' });
  const onSort = (field: RequisitionSortField) => setSort((cur) => nextSort(cur, field, field === 'qty' || field === 'amount'));
  const shownItems = groupIssue ? filteredItems : sortRequisitions(filteredItems, sort);
  // A code with one requisition has no header. Requests go out by list mail from the batch bar.
  const tableEntries: TableEntry[] = groupIssue
    ? codeGroups(filteredItems, groupIssue).flatMap((group): TableEntry[] =>
        group.reqs.length > 1
          ? [{ kind: 'group', group, issue: groupIssue }, ...filteredItems.filter((r) => group.reqs.includes(r)).map((req) => ({ kind: 'req' as const, req }))]
          : [{ kind: 'req', req: group.reqs[0] }],
      )
    : shownItems.map((req) => ({ kind: 'req' as const, req }));

  const selectedReq = requisitions.find((r) => r.id === selectedReqId) ?? null;
  const selectedItem = selectedReq?.itemCode ? lookupQCode(selectedReq.itemCode) : null;
  const selectedIndex = selectedReq ? shownItems.findIndex((r) => r.id === selectedReq.id) : -1;
  const { selectedVisible } = b.selection;

  return (
    <div className="space-y-4 w-full max-w-full overflow-x-clip">
      <Tabs<Perspective>
        ariaLabel={t('requisitions.perspectives')}
        active={perspective}
        onChange={setPerspective}
        showZeroCount
        actions={
          perspective !== 'LEADER_SESSION' && (
            <span className="text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
              {t('reviewList.shown', { shown: filteredItems.length, total: scopedItems.length })}
            </span>
          )
        }
        tabs={[
          { id: 'MY_PROCESS', label: t('requisitions.tabMyProcess', { process: isAnyProcess(engineerProcess) ? t('requisitions.allProcesses') : engineerProcess }), count: processItemsCount, icon: <Workflow className="w-3.5 h-3.5" /> },
          { id: 'LEC_WORKBENCH', label: t('requisitions.tabPreCheck'), count: openCount, icon: <ShieldCheck className="w-3.5 h-3.5" /> },
          { id: 'APPRAISAL_PREP', label: t('requisitions.tabAppraisalPrep'), count: leaderQueueCount, icon: <ClipboardList className="w-3.5 h-3.5" /> },
          { id: 'LEADER_SESSION', label: t('requisitions.tabLeaderReview'), count: leaderQueueCount, icon: <UserCheck className="w-3.5 h-3.5" /> },
          { id: 'APPRAISAL', label: t('requisitions.tabMonthly'), count: monthlyAppraisalCount, icon: <Calendar className="w-3.5 h-3.5" /> },
          { id: 'ALL', label: t('requisitions.tabAll'), count: requisitions.length, icon: <FileText className="w-3.5 h-3.5" /> },
        ]}
      />
      {perspective === 'LEADER_SESSION' && <LeaderSessionPanel />}

      {perspective !== 'LEADER_SESSION' && (
        <div className="space-y-3">
          {perspective === 'APPRAISAL_PREP' && canReview && (
            <LecOverview
              queue={appraisalQueue}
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
            />
          )}
          <RequisitionsFilterCard f={f} canReview={canReview} overdue={overdue} onClear={clearSelection} />
          {perspective === 'APPRAISAL_PREP' && canReview && f.prepView === 'GRID' ? (
            <>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-surface dark:bg-slate-900 shadow-sm flex flex-wrap items-center gap-1.5 px-3 py-2 text-xs">
                <ScopeChips f={f} onClear={clearSelection} />
              </div>
              <AppraisalGrid reqs={filteredItems} reasons={demandReasons} groups={reasonGroups} review={reviewRequisition} canEdit={canReview} />
            </>
          ) : (
            <RequisitionsTable
              entries={tableEntries}
              mode={{ canReview, isCheck, isPrep, groupIssue }}
              sort={sort}
              onSort={onSort}
              selection={{ ids: b.selection.selectedReqIds, allVisible: b.selection.allVisibleSelected, toggleAll: b.selection.toggleAll, toggle: b.selection.toggleOne }}
              openId={selectedReqId}
              overdue={overdue}
              chips={<ScopeChips f={f} onClear={clearSelection} />}
              stopReasonOf={stopReasonOf}
              emsBadge={(req) => up005Code(req) && <EmsAssignBadge buyer={emsAssign.buyers.get(up005Code(req))} contacts={b.contacts} loading={emsAssign.loading} />}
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
          position={selectedIndex < 0 ? undefined : { index: selectedIndex, total: shownItems.length }}
          onStep={(delta) => {
            const next = shownItems[selectedIndex + delta];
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
          confirmApprove={b.confirmApprove}
          onConfirmApprove={b.setConfirmApprove}
          onApprove={b.handlers.handleApprove}
          onRequest={b.setRequestMode}
          assignWho={b.assignWho}
          onAssignWho={b.setAssignWho}
          contacts={b.contacts}
          onAssign={b.handlers.handleAssign}
          onEmsRequest={b.handlers.handleEmsRequest}
          onCheckEms={() => void b.handlers.handleCheckEms()}
          checkingEms={b.checkingEms}
          onReassign={() => b.reassign.setOpen(true)}
          onPoRequest={b.handlers.handleSystemRequest}
          onNotify={b.handlers.handleSendEmail}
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
    </div>
  );
};
