import { useEffect, useMemo, useState } from 'react';
import { useProcurement } from '../context/ProcurementContext';
import { DEFAULT_OVERDUE_POLICY, OverdueAlert, OverduePolicy, overdueAlerts } from '../utils/overdue';
import { usePersistentState } from './usePersistentState';

/** localStorage key of the thresholds (saved on procurement-api as `overdue-alerts`). */
export const OVERDUE_POLICY_KEY = 'ops_procurement_overdue_alerts';
const TICK_MS = 5 * 60 * 1000;

/** The ADMIN's thresholds, with the defaults for anything not set. */
export function useOverduePolicy(): OverduePolicy {
  const [policy] = usePersistentState<OverduePolicy>(OVERDUE_POLICY_KEY, DEFAULT_OVERDUE_POLICY);
  return { ...DEFAULT_OVERDUE_POLICY, ...policy };
}

/** Current time, moved on every few minutes so waiting times stay fresh. */
export function useTick(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

/** Every overdue requisition (whoever must act), by requisition id. */
export function useOverdueByRequisition(): ReadonlyMap<string, OverdueAlert> {
  const { requisitions } = useProcurement();
  const policy = useOverduePolicy();
  const now = useTick();
  const key = JSON.stringify(policy);
  return useMemo(
    () => new Map(overdueAlerts(requisitions, policy, now).map((a) => [a.requisitionId, a])),
    [requisitions, key, now], // eslint-disable-line react-hooks/exhaustive-deps
  );
}
