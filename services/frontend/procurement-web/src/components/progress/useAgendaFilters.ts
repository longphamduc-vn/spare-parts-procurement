import { useState } from 'react';
import { processKey } from '../../utils/sgTarget';
import { reasonGroupOf, type AgendaGrouping } from '../../utils/leaderReview';
import type { RequisitionItem } from '../../types/requisition';

export type KeyCounts = [string, { count: number; amount: number }][];

const countBy = (queue: readonly RequisitionItem[], key: (r: RequisitionItem) => string): KeyCounts => {
  const m = new Map<string, { count: number; amount: number }>();
  for (const r of queue) {
    const cur = m.get(key(r)) ?? { count: 0, amount: 0 };
    m.set(key(r), { count: cur.count + 1, amount: cur.amount + (r.approvedQuantity ?? r.quantity) * (r.estimatedPrice || 0) });
  }
  return [...m.entries()].sort((a, b) => b[1].amount - a[1].amount);
};

/**
 * Processes and reason groups (LEC's, set in the appraisal preparation) the leader looks at
 * (empty = all), and how the items are listed.
 */
export function useAgendaFilters(queue: readonly RequisitionItem[]) {
  const [processFilter, setProcessFilter] = useState<Set<string>>(new Set());
  const [reasonFilter, setReasonFilter] = useState<Set<string>>(new Set());
  // By LEC's reason group by default: the leader decides per main reason.
  const [grouping, setGrouping] = useState<AgendaGrouping>('REASON');

  const visibleQueue = queue.filter(
    (r) => (!processFilter.size || processFilter.has(processKey(r))) && (!reasonFilter.size || reasonFilter.has(reasonGroupOf(r))),
  );
  /** One cell of the overview matrix, or 'ALL'. */
  const pick = (p: string, r: string) => {
    setProcessFilter(p === 'ALL' ? new Set() : new Set([p]));
    setReasonFilter(r === 'ALL' ? new Set() : new Set([r]));
  };
  return {
    processFilter,
    setProcessFilter,
    reasonFilter,
    setReasonFilter,
    grouping,
    setGrouping,
    processCounts: countBy(queue, processKey),
    reasonCounts: countBy(queue, reasonGroupOf),
    visibleQueue,
    pick,
  };
}

export type AgendaFilters = ReturnType<typeof useAgendaFilters>;
