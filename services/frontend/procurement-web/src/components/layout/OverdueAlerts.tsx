import React, { useEffect, useMemo, useState } from 'react';
import { Bell } from 'lucide-react';
import { useProcurement } from '../../context/ProcurementContext';
import { useLanguage } from '../../context/LanguageContext';
import { useOverduePolicy, useTick } from '../../hooks/useOverdue';
import { usePermissions } from '../../hooks/usePermissions';
import { usePersistentState } from '../../hooks/usePersistentState';
import { overdueAlerts } from '../../utils/overdue';

const SEEN_KEY = 'ops_procurement_overdue_notified';

const canNotify = () => typeof window !== 'undefined' && 'Notification' in window;

/**
 * Bell of the header: requisitions waiting past the ADMIN's thresholds that the user must act on
 * (LEC: checks, POs, ETAs; requestor: answers asked, ETAs of their requisitions). A new alert is
 * also shown once as a Windows notification when the user allowed them.
 */
export const OverdueAlerts: React.FC = () => {
  const { t } = useLanguage();
  const { requisitions, currentUser, setActiveView } = useProcurement();
  const can = usePermissions();
  const policy = useOverduePolicy();
  const [seen, setSeen] = usePersistentState<string[]>(SEEN_KEY, []);
  const now = useTick();
  const [open, setOpen] = useState(false);
  const [permission, setPermission] = useState(() => (canNotify() ? Notification.permission : 'denied'));

  const alerts = useMemo(
    () =>
      can.readRequisitions
        ? overdueAlerts(requisitions, policy, now, {
            lec: can.reviewRequisitions,
            requestorEmployeeId: can.registerPurchases ? currentUser.employeeId : undefined,
          })
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [requisitions, JSON.stringify(policy), now, can.readRequisitions, can.reviewRequisitions, can.registerPurchases, currentUser.employeeId],
  );

  // Windows notification, once per alert.
  useEffect(() => {
    const fresh = alerts.filter((a) => !seen.includes(a.id));
    if (!fresh.length) return;
    if (permission === 'granted') {
      for (const a of fresh.slice(0, 3)) {
        try {
          new Notification(a.title, { body: a.message, tag: a.id });
        } catch {
          /* not allowed in this context */
        }
      }
    }
    const live = new Set(alerts.map((a) => a.id));
    setSeen([...seen.filter((id) => live.has(id)), ...fresh.map((a) => a.id)]);
  }, [alerts]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!can.readRequisitions) return null;
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={t('header.overdue.buttonN', { n: alerts.length })}
        className="relative p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 dark:text-slate-400"
      >
        <Bell className="w-4 h-4" />
        {alerts.length > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold leading-4 text-center">
            {alerts.length}
          </span>
        )}
      </button>
      {open && (
        <div
          role="dialog"
          aria-label={t('header.overdue.title')}
          className="absolute right-0 mt-2 w-80 max-h-96 overflow-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-surface dark:bg-slate-900 shadow-lg z-50 text-xs"
        >
          <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800 font-bold text-slate-700 dark:text-slate-200">
            {t('header.overdue.heading', { n: alerts.length })}
          </div>
          {alerts.length === 0 && <p className="px-3 py-3 text-slate-500 dark:text-slate-400">{t('header.overdue.none')}</p>}
          {alerts.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => {
                setOpen(false);
                setActiveView(a.audience === 'LEC' && can.reviewRequisitions ? 'requisitions' : 'progress');
              }}
              className="block w-full text-left px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-800 border-b border-slate-50 dark:border-slate-800"
            >
              <div className="font-semibold text-slate-800 dark:text-slate-100">{a.title}</div>
              <div className="text-slate-500 dark:text-slate-400">{a.message}</div>
            </button>
          ))}
          {canNotify() && permission === 'default' && (
            <button
              type="button"
              onClick={() => void Notification.requestPermission().then(setPermission)}
              className="block w-full px-3 py-2 text-blue-600 hover:bg-blue-50 dark:hover:bg-slate-800 font-semibold"
            >
              {t('header.overdue.notifications')}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
