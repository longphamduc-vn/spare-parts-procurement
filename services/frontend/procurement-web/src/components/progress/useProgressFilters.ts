import { useCallback, useEffect, useMemo, useReducer } from 'react';
import { useOverdueByRequisition } from '../../hooks/useOverdue';
import { useProcurement } from '../../context/ProcurementContext';
import { useReplenishment } from '../../context/ReplenishmentContext';
import type { RequisitionItem } from '../../types/requisition';
import { deliveryRisk } from '../../utils/progress';

export type StateFilter = 'OPEN' | 'ACTION_NEEDED' | 'ORDERED' | 'DONE' | 'REJECTED' | 'ALL';
export type RiskFilter = 'ALL' | 'LATE' | 'TIGHT' | 'NO_ETA';

export const OPEN_EXCLUDED = ['FULFILLED', 'REJECTED', 'WITHDRAWN', 'QUOTED'];

/** The Progress screen's filters; ``onlyMine`` is the scope and is not reset with the others. */
export interface ProgressFilter {
  query: string;
  state: StateFilter;
  reason: string;
  risk: RiskFilter;
  team: string;
  overdueOnly: boolean;
  onlyMine: boolean;
}

export type SetProgressFilter = (patch: Partial<ProgressFilter>) => void;

export const RESET_FILTERS: Partial<ProgressFilter> = { query: '', state: 'OPEN', reason: 'ALL', team: 'ALL', risk: 'ALL', overdueOnly: false };

const reducer = (f: ProgressFilter, patch: Partial<ProgressFilter>): ProgressFilter => ({ ...f, ...patch });

const matchesQuery = (r: RequisitionItem, q: string, customNames: Record<string, string>) =>
  [r.code, r.itemCode, r.customName, r.title, r.batchId, r.requestorName, r.emsPrvNo, r.systemRequestId, r.ebomEmNo, r.itemCode && customNames[r.itemCode]].some((v) =>
    v?.toLowerCase().includes(q),
  );

function matchesState(r: RequisitionItem, state: StateFilter, needsAction: (r: RequisitionItem) => boolean): boolean {
  if (state === 'OPEN') return !OPEN_EXCLUDED.includes(r.status);
  if (state === 'ACTION_NEEDED') return needsAction(r);
  if (state === 'ORDERED') return r.status === 'ORDERED';
  if (state === 'DONE') return r.status === 'FULFILLED' || r.status === 'QUOTED';
  if (state === 'REJECTED') return r.status === 'REJECTED' || r.status === 'WITHDRAWN';
  return true;
}

function matchesRisk(r: RequisitionItem, risk: RiskFilter): boolean {
  if (risk === 'LATE' || risk === 'TIGHT') return deliveryRisk(r) === risk;
  if (risk === 'NO_ETA') return !r.eta && !OPEN_EXCLUDED.includes(r.status);
  return true;
}

/** Filters, figures and rows of the Progress screen, newest requisition first. */
export function useProgressFilters() {
  const { requisitions, currentRole, currentUser, teamsList } = useProcurement();
  const { customNames } = useReplenishment();
  const overdue = useOverdueByRequisition();
  const [filter, setFilter] = useReducer(reducer, currentRole, (role) => ({
    query: '',
    state: 'OPEN' as StateFilter,
    reason: 'ALL',
    risk: 'ALL' as RiskFilter,
    team: 'ALL',
    overdueOnly: false,
    onlyMine: role === 'REQUESTOR',
  }));

  // Engineers see their own requests by default; LEC and admins see everyone's.
  useEffect(() => setFilter({ onlyMine: currentRole === 'REQUESTOR' }), [currentRole]);

  const needsAction = useCallback(
    (r: RequisitionItem) => {
      if (currentRole === 'REQUESTOR') return r.status === 'FEEDBACK_PENDING';
      if (currentRole === 'APPROVER' || currentRole === 'ADMIN') {
        return r.status === 'SUBMITTED' || r.status === 'PENDING' || r.status === 'UNDER_REVIEW';
      }
      return r.status === 'FEEDBACK_PENDING' || r.status === 'APPROVED';
    },
    [currentRole],
  );

  const scoped = useMemo(
    () => requisitions.filter((r) => !filter.onlyMine || r.requestorEmployeeId === currentUser.employeeId),
    [requisitions, filter.onlyMine, currentUser.employeeId],
  );

  const summary = useMemo(() => {
    const s = { open: 0, actionNeeded: 0, ordered: 0, late: 0, tight: 0, breached: 0 };
    for (const r of scoped) {
      if (!OPEN_EXCLUDED.includes(r.status)) s.open++;
      if (needsAction(r)) s.actionNeeded++;
      if (r.status === 'ORDERED') s.ordered++;
      const risk = deliveryRisk(r);
      if (risk === 'LATE') s.late++;
      else if (risk === 'TIGHT') s.tight++;
      if (overdue.has(r.id)) s.breached++;
    }
    return s;
  }, [scoped, needsAction, overdue]);

  const rows = useMemo(() => {
    const q = filter.query.trim().toLowerCase();
    const teamName = filter.team !== 'ALL' ? teamsList.find((tm) => tm.id === filter.team)?.name : undefined;
    return scoped
      .filter(
        (r) =>
          matchesState(r, filter.state, needsAction) &&
          (filter.reason === 'ALL' || r.demandType === filter.reason) &&
          (filter.team === 'ALL' || r.team === filter.team || r.department === teamName) &&
          matchesRisk(r, filter.risk) &&
          (!filter.overdueOnly || overdue.has(r.id)) &&
          (!q || matchesQuery(r, q, customNames)),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [scoped, overdue, filter, needsAction, teamsList, customNames]);

  const hasCustomFilters =
    Boolean(filter.query.trim()) || filter.state !== 'OPEN' || filter.reason !== 'ALL' || filter.team !== 'ALL' || filter.risk !== 'ALL' || filter.overdueOnly;

  return { filter, setFilter, summary, rows, overdue, hasCustomFilters };
}

export type ProgressFilters = ReturnType<typeof useProgressFilters>;
