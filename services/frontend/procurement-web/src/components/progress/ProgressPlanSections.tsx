import React from 'react';
import { CalendarClock, Truck } from 'lucide-react';
import { usePermissions } from '../../hooks/usePermissions';
import { buttonClass, inputClass, labelClass } from '../common/Drawer';
import { useToast } from '../common/Toast';
import { useLanguage } from '../../context/LanguageContext';
import { useProcurement } from '../../context/ProcurementContext';
import type { RequisitionItem } from '../../types/requisition';
import { allowedActions } from '../../utils/review';
import { deliveryChange, deliveryErrors, usageErrors, type DeliveryFormState, type UsagePlanForm } from './progressPlanForms';

const DateField: React.FC<{ label: string; aria: string; value: string; min?: string; disabled: boolean; onChange: (v: string) => void }> = ({
  label,
  aria,
  value,
  min,
  disabled,
  onChange,
}) => (
  <div>
    <label className={labelClass}>{label}</label>
    <input type="date" aria-label={aria} value={value} min={min || undefined} onChange={(e) => onChange(e.target.value)} disabled={disabled} className={inputClass} />
  </div>
);

/** The engineer's usage plan; a change needs a reason and is logged for LEC. */
export const UsagePlanSection: React.FC<{ req: RequisitionItem; isOwner: boolean; plan: UsagePlanForm }> = ({ req, isOwner, plan }) => {
  const { currentRole, currentUser, reviewRequisition } = useProcurement();
  const { t } = useLanguage();
  const notify = useToast();
  const can = usePermissions();
  const canEditPlan = allowedActions(req, { employeeId: currentUser.employeeId, name: currentUser.name, role: currentRole }).includes('UPDATE_USAGE');
  const { usageStart, setUsageStart, usageEnd, setUsageEnd, reason, setReason, error, setError } = plan;

  const changed = usageStart !== (req.usageStart ?? '') || usageEnd !== (req.usageEnd ?? '');
  const inlineErrors = changed ? usageErrors(usageStart, usageEnd, t) : [];

  const save = () => {
    const err = reviewRequisition(req.id, 'UPDATE_USAGE', { note: reason, changes: { usageStart: usageStart || undefined, usageEnd: usageEnd || undefined } });
    setError(err);
    if (err) return;
    setReason('');
    notify(t('progressDetail.plan.updated', { code: req.code }));
  };

  return (
    <section className="space-y-2 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
      <h4 className="font-bold flex items-center gap-1.5">
        <CalendarClock className="w-3.5 h-3.5 text-indigo-500" /> {t('progress.usagePlanTitle', 'Usage plan (engineer)')}
      </h4>
      <div className="grid grid-cols-2 gap-2">
        <DateField label={t('progressDetail.plan.start')} aria={t('progressDetail.plan.usageStart')} value={usageStart} onChange={setUsageStart} disabled={!canEditPlan} />
        <DateField label={t('progressDetail.plan.end')} aria={t('progressDetail.plan.usageEnd')} value={usageEnd} min={usageStart} onChange={setUsageEnd} disabled={!canEditPlan} />
      </div>
      {canEditPlan ? (
        <div className="space-y-2">
          <div>
            <label className={labelClass} htmlFor="usage-reason">
              {t('progressDetail.plan.reasonLabel')}
            </label>
            <input
              id="usage-reason"
              aria-label={t('progressDetail.plan.reasonAria')}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              disabled={!changed}
              className={inputClass}
              placeholder={t(changed ? 'progressDetail.plan.reasonExample' : 'progressDetail.plan.changeDateFirst')}
            />
          </div>
          {inlineErrors.map((e) => (
            <p key={e} className="text-rose-600 font-semibold">
              {e}
            </p>
          ))}
          {error && <p className="text-rose-600 font-semibold">{error}</p>}
          <button type="button" onClick={save} disabled={!changed || !usageStart || !usageEnd || inlineErrors.length > 0 || !reason.trim()} className={buttonClass.primary}>
            {t('progressDetail.plan.update')}
          </button>
        </div>
      ) : (
        <p className="text-slate-500 dark:text-slate-400">
          {t(isOwner ? 'progressDetail.plan.closed' : can.editDelivery ? 'progressDetail.plan.byRequestorLec' : 'progressDetail.plan.byRequestor')}
        </p>
      )}
      {req.changeLog?.some((c) => c.field === 'usageStart' || c.field === 'usageEnd') && (
        <ul className="text-[11px] text-slate-500 space-y-0.5 pt-1 border-t border-slate-100 dark:border-slate-800 dark:text-slate-400">
          {(req.reviewHistory ?? [])
            .filter((e) => e.action === 'UPDATE_USAGE')
            .map((e) => (
              <li key={e.id}>
                {e.at.slice(0, 10)} · {e.by}: {e.note}
              </li>
            ))}
        </ul>
      )}
    </section>
  );
};

/** LEC re-schedules the usage plan and keeps ETD / ETA; saving tells the engineer. */
export const DeliverySection: React.FC<{ req: RequisitionItem; isClosed: boolean; delivery: DeliveryFormState }> = ({ req, isClosed, delivery }) => {
  const { currentUser, updateRequisition, addFeedback } = useProcurement();
  const { t } = useLanguage();
  const notify = useToast();
  const canEdit = usePermissions().editDelivery && !isClosed;
  const { form, set } = delivery;

  const errors = deliveryErrors(form, req, t);

  const save = () => {
    const { changed, patch, message } = deliveryChange(form, req, currentUser.name);
    if (!changed) {
      notify(t('progressDetail.plan.nothingChanged'));
      return;
    }
    updateRequisition(req.id, patch);
    // Log the change in the requisition conversation so the engineer sees it.
    if (message) addFeedback(req.id, currentUser.name, 'REVIEWER', message, undefined, currentUser.employeeId);
    notify(t('progressDetail.plan.saved', { code: req.code }));
  };

  return (
    <section className="space-y-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
      <h4 className="font-bold flex items-center gap-1.5">
        <Truck className="w-3.5 h-3.5 text-blue-500" /> {t('progress.lecDeliveryTitle', 'LEC: re-scheduled usage & delivery')}
      </h4>
      <div className="grid grid-cols-2 gap-2">
        <DateField label={t('progressDetail.plan.replanStart')} aria={t('progressDetail.plan.replanStart')} value={form.replanStart} onChange={(v) => set({ replanStart: v })} disabled={!canEdit} />
        <DateField label={t('progressDetail.plan.replanEnd')} aria={t('progressDetail.plan.replanEnd')} value={form.replanEnd} min={form.replanStart} onChange={(v) => set({ replanEnd: v })} disabled={!canEdit} />
        <DateField label={t('progressDetail.plan.etd')} aria="ETD" value={form.etd} onChange={(v) => set({ etd: v })} disabled={!canEdit} />
        <DateField label={t('progressDetail.plan.eta')} aria="ETA" value={form.eta} min={form.etd} onChange={(v) => set({ eta: v })} disabled={!canEdit} />
        <div className="col-span-2">
          <label className={labelClass}>{t('progressDetail.plan.replanNote')}</label>
          <input
            aria-label={t('progressDetail.plan.replanNote')}
            value={form.replanNote}
            onChange={(e) => set({ replanNote: e.target.value })}
            disabled={!canEdit}
            className={inputClass}
            placeholder={t('progressDetail.plan.whyMoved')}
          />
        </div>
      </div>
      {errors.map((e) => (
        <p key={e} className="text-rose-600 font-semibold">
          {e}
        </p>
      ))}
      {canEdit ? (
        <button type="button" onClick={save} disabled={errors.length > 0} className={buttonClass.primary}>
          {t('progressDetail.plan.saveNotify')}
        </button>
      ) : (
        <p className="text-slate-500 dark:text-slate-400">{isClosed ? t('progress.closedDeliveryNote', 'Closed requisition: delivery dates are locked.') : t('progressDetail.plan.byLec')}</p>
      )}
      {(req.replannedBy || req.deliveryUpdatedBy) && (
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          {req.replannedBy && `${t('progressDetail.plan.replannedBy', { name: req.replannedBy, date: req.replannedAt?.slice(0, 10) ?? '' })} `}
          {req.deliveryUpdatedBy && t('progressDetail.plan.deliveryBy', { name: req.deliveryUpdatedBy, date: req.deliveryUpdatedAt?.slice(0, 10) ?? '' })}
        </p>
      )}
    </section>
  );
};
