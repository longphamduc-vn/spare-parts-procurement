import { useCallback, useMemo, useState } from 'react';
import { isAnyProcess } from '../utils/masterData';
import { useFollowedState } from './useFollowedState';
import { processKey } from '../utils/sgTarget';
import { NO_GROUP } from '../utils/reasonGroups';
import { isOpenForReview, stageOf } from '../utils/review';
import { lecCheck, lecCheckOrder, matchesReadiness, type ReadinessFilter } from '../utils/lecCheck';
import {
  matchesActiveCodeState,
  matchesActiveCodeSub,
  matchesPriceStage,
  matchesPriceSub,
  matchesStatusFilter,
  statusFiltersFor,
  type ActiveCodeStateFilter,
  type ActiveCodeSubFilter,
  type Perspective,
  type PriceStage,
  type PriceSubFilter,
} from '../components/requisitions/requisitionList';
import type { ProcessType, RequisitionItem } from '../types';
import type { RequisitionsLink } from '../utils/dashboard';
import { matchesPurpose, type PurposeFilter } from '../utils/requisitionPurpose';

const REVIEW_ONLY: Perspective[] = ['LEC_WORKBENCH', 'APPRAISAL_PREP', 'LEADER_SESSION', 'PO_REQUEST'];

/**
 * Tab, search and filters of the requisitions list, and the rows they leave.
 * ``scopedItems``: rows of the tab, search and demand reason (the figures and chip counts are
 * taken from these, so they always add up to what the table shows); ``filteredItems``: after the
 * status chip, or in the LEC check the readiness and price step, ordered for the check.
 */
export type GroupBy = 'DEFAULT' | 'TEAM' | 'PROCESS' | 'TEAM_PROCESS';

export function useRequisitionFilters(
  requisitions: readonly RequisitionItem[],
  appraisalIds: ReadonlySet<string>,
  opts: { link: RequisitionsLink | null; canReview: boolean; defaultProcess: ProcessType; stopReasonOf?: (itemCode?: string) => string },
) {
  const { link, canReview, stopReasonOf } = opts;
  const [perspective, setPerspectiveState] = useState<Perspective>(() => {
    if (link?.perspective && (canReview || !REVIEW_ONLY.includes(link.perspective))) return link.perspective;
    return canReview ? 'LEC_WORKBENCH' : 'MY_PROCESS';
  });
  const [searchTerm, setSearchTerm] = useState('');
  // A dashboard link opens a given tab (and status chip) through the router state.
  const [statusFilter, setStatusFilter] = useState(link?.status ?? 'ALL');
  // Demand reason and purpose selects: one state, so the hook does not grow another useState.
  const [selects, setSelects] = useState<{ demand: string; purpose: PurposeFilter }>({ demand: 'ALL', purpose: 'ALL' });
  const { demand: demandFilter, purpose: purposeFilter } = selects;
  const setDemandFilter = (demand: string) => setSelects((s) => ({ ...s, demand }));
  const setPurposeFilter = (purpose: PurposeFilter) => setSelects((s) => ({ ...s, purpose }));
  // Appraisal preparation: LEC's reason group (NO_GROUP = not grouped yet).
  const [groupFilter, setGroupFilter] = useState('ALL');
  // LEC workbench: process picked in the overview ('ALL' = every process).
  const [lecProcess, setLecProcess] = useState('ALL');
  // The header's process leads; the screen may pick another until the header changes.
  const [engineerProcess, setEngineerProcess] = useFollowedState<ProcessType>(opts.defaultProcess);
  const [readiness, setReadiness] = useState<ReadinessFilter>('ALL');
  const [priceStage, setPriceStage] = useState<PriceStage>('ALL');
  const [priceSubFilter, setPriceSubFilter] = useState<PriceSubFilter>('ALL');
  const [activeCodeSubFilter, setActiveCodeSubFilter] = useState<ActiveCodeSubFilter>('ALL');
  const [activeCodeStateFilter, setActiveCodeStateFilter] = useState<ActiveCodeStateFilter>('ALL');
  // null: not picked by the user, so each list takes its own grouping (see groupBy below).
  const [groupByChoice, setGroupBy] = useState<GroupBy | null>(null);
  // Appraisal preparation: the spreadsheet (reason group, over) or the usual list.
  const [prepView, setPrepView] = useState<'GRID' | 'LIST'>('GRID');

  const setPerspective = (p: Perspective) => {
    setPerspectiveState(p);
    if (!statusFiltersFor(p).some((f) => f.id === statusFilter)) setStatusFilter('ALL');
  };

  // Appraisal preparation: the requisitions in the appraisal, narrowed by the overview's process and reason group.
  const inPrepScope = useCallback(
    (r: RequisitionItem) =>
      appraisalIds.has(r.id) &&
      (lecProcess === 'ALL' || processKey(r) === lecProcess) &&
      (groupFilter === 'ALL' || (r.reasonGroup || NO_GROUP) === groupFilter),
    [appraisalIds, lecProcess, groupFilter],
  );
  // The appraisal grid hides the filter card, so none of the card's filters (find, demand, purpose, status) apply to it.
  const prepGridItems = useMemo(() => requisitions.filter(inPrepScope), [requisitions, inPrepScope]);

  const scopedItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return requisitions.filter((r) => {
      if (perspective === 'MY_PROCESS' && !isAnyProcess(engineerProcess) && r.processStep !== engineerProcess && !isAnyProcess(r.processStep)) return false;
      if (perspective === 'LEC_WORKBENCH' && (!isOpenForReview(r.status) || appraisalIds.has(r.id))) return false;
      if (perspective === 'APPRAISAL_PREP' && !inPrepScope(r)) return false;
      if (perspective === 'APPRAISAL' && !r.monthlyAppraisal) return false;
      if (perspective === 'PO_REQUEST' && (r.status !== 'APPROVED' || r.systemRequested)) return false;
      const hay = [r.title, r.code, r.itemCode, r.customName, r.department, r.requestedBy, r.machineName, r.assignedReviewer, r.systemRequestId, r.ebomEmNo];
      if (q && !hay.some((v) => v?.toLowerCase().includes(q))) return false;
      if (!matchesPurpose(r, purposeFilter)) return false;
      return demandFilter === 'ALL' || (demandFilter === 'Other' ? !r.demandType : r.demandType === demandFilter);
    });
  }, [requisitions, perspective, engineerProcess, searchTerm, demandFilter, purposeFilter, inPrepScope, appraisalIds]);

  // LEC check & Request PO re-check: filtered by readiness and ordered urgent, ready, longest waiting.
  const isPoRequest = perspective === 'PO_REQUEST';
  const isCheck = perspective === 'LEC_WORKBENCH' || isPoRequest;
  const isPrep = perspective === 'APPRAISAL_PREP';
  const inCheckScope = useCallback((r: RequisitionItem) => isPoRequest || stageOf(r) === 'LEC', [isPoRequest]);
  const matchesTabReadiness = useCallback(
    (r: RequisitionItem, rf: ReadinessFilter) => {
      const c = lecCheck(r);
      if (isPoRequest && rf === 'READY') return !matchesReadiness(c, 'ACTIVE_CODE') && !matchesReadiness(c, 'QUOTE');
      return matchesReadiness(c, rf);
    },
    [isPoRequest],
  );
  const quoteScoped = useMemo(
    () => (isCheck ? scopedItems.filter((r) => matchesReadiness(lecCheck(r), 'QUOTE') && inCheckScope(r)) : []),
    [isCheck, inCheckScope, scopedItems],
  );
  const activeCodeScoped = useMemo(
    () => (isCheck ? scopedItems.filter((r) => matchesReadiness(lecCheck(r), 'ACTIVE_CODE') && inCheckScope(r)) : []),
    [isCheck, inCheckScope, scopedItems],
  );
  const filteredItems = useMemo(
    () =>
      isCheck
        ? scopedItems
            .filter(
              (r) =>
                matchesTabReadiness(r, readiness) &&
                (readiness === 'ALL' || readiness === 'REQUESTOR' || inCheckScope(r)) &&
                (readiness !== 'QUOTE' || (matchesPriceStage(r, priceStage) && matchesPriceSub(r, priceSubFilter))) &&
                (readiness !== 'ACTIVE_CODE' || matchesActiveCodeSub(stopReasonOf?.(r.itemCode), activeCodeSubFilter)) &&
                (readiness !== 'ACTIVE_CODE' || matchesActiveCodeState(r, activeCodeStateFilter)),
            )
            // By code: the requisitions of one Q-code next to each other.
            .sort((a, b) => (readiness === 'ACTIVE_CODE' || readiness === 'QUOTE' ? (a.itemCode ?? '').localeCompare(b.itemCode ?? '') : 0) || lecCheckOrder(a, b))
        : scopedItems.filter((r) => matchesStatusFilter(r.status, statusFilter)),
    [scopedItems, statusFilter, isCheck, inCheckScope, matchesTabReadiness, readiness, priceStage, priceSubFilter, activeCodeSubFilter, activeCodeStateFilter, stopReasonOf],
  );
  // LEC check by code (Active Code, price): a header row per Q-code, then its requisitions.
  const groupIssue: 'ACTIVE_CODE' | 'QUOTE' | null = isCheck && (readiness === 'ACTIVE_CODE' || readiness === 'QUOTE') ? readiness : null;
  // The LEC check's Active Code and Price chips group by Q-code (DEFAULT); other lists by team and process.
  const groupBy: GroupBy = groupByChoice ?? (groupIssue ? 'DEFAULT' : 'TEAM_PROCESS');

  return {
    perspective, setPerspective, searchTerm, setSearchTerm, statusFilter, setStatusFilter,
    demandFilter, setDemandFilter, purposeFilter, setPurposeFilter, groupFilter, setGroupFilter, lecProcess, setLecProcess,
    engineerProcess, setEngineerProcess, readiness, setReadiness, priceStage, setPriceStage, priceSubFilter, setPriceSubFilter,
    activeCodeSubFilter, setActiveCodeSubFilter,
    activeCodeStateFilter, setActiveCodeStateFilter,
    groupBy, setGroupBy,
    prepView, setPrepView,
    scopedItems, prepGridItems, quoteScoped, activeCodeScoped, filteredItems, isCheck, isPrep, groupIssue, stopReasonOf,
  };
}

export type RequisitionFilters = ReturnType<typeof useRequisitionFilters>;
