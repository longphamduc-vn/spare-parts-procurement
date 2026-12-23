import { useEffect, useState } from 'react';
import type { RequisitionItem } from '../../types/requisition';
import type { Translate } from '../../i18n/translate';

export const usageErrors = (start: string, end: string, t: Translate): string[] => {
  const todayIso = new Date().toISOString().slice(0, 10);
  return [end && start && end < start && t('progressDetail.plan.errUsageOrder'), start && start < todayIso && t('progressDetail.plan.errUsagePast')].filter(Boolean) as string[];
};

/** The engineer's usage plan form; kept by the drawer so it survives a tab switch. */
export function useUsagePlanForm(req: RequisitionItem) {
  const [usageStart, setUsageStart] = useState(req.usageStart ?? '');
  const [usageEnd, setUsageEnd] = useState(req.usageEnd ?? '');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Keep form fields aligned if the requisition changes externally (e.g. via ReviewPanel RESUBMIT).
  useEffect(() => {
    setUsageStart(req.usageStart ?? '');
    setUsageEnd(req.usageEnd ?? '');
  }, [req.usageStart, req.usageEnd]);

  return { usageStart, setUsageStart, usageEnd, setUsageEnd, reason, setReason, error, setError };
}

export type UsagePlanForm = ReturnType<typeof useUsagePlanForm>;

export interface DeliveryForm {
  replanStart: string;
  replanEnd: string;
  replanNote: string;
  etd: string;
  eta: string;
}

const formOf = (req: RequisitionItem): DeliveryForm => ({
  replanStart: req.replannedUsageStart ?? '',
  replanEnd: req.replannedUsageEnd ?? '',
  replanNote: req.replanNote ?? '',
  etd: req.etd ?? '',
  eta: req.eta ?? '',
});

export function deliveryErrors(f: DeliveryForm, req: RequisitionItem, t: Translate): string[] {
  const start = f.replanStart || req.usageStart;
  const end = f.replanEnd || req.usageEnd;
  return [
    (f.replanStart || f.replanEnd) && start && end && end < start && t('progressDetail.plan.errReplanOrder'),
    f.etd && f.eta && f.eta < f.etd && t('progressDetail.plan.errEtaEtd'),
  ].filter(Boolean) as string[];
}

/** What changed, the patch with who changed it, and the note for the requisition conversation. */
export function deliveryChange(f: DeliveryForm, req: RequisitionItem, who: string) {
  const now = new Date().toISOString();
  const patch: Partial<RequisitionItem> = {
    replannedUsageStart: f.replanStart || undefined,
    replannedUsageEnd: f.replanEnd || undefined,
    replanNote: f.replanNote.trim() || undefined,
    etd: f.etd || undefined,
    eta: f.eta || undefined,
  };
  const replanChanged = patch.replannedUsageStart !== req.replannedUsageStart || patch.replannedUsageEnd !== req.replannedUsageEnd;
  const noteChanged = patch.replanNote !== (req.replanNote || undefined);
  const deliveryChanged = patch.etd !== req.etd || patch.eta !== req.eta;
  if (replanChanged || noteChanged) Object.assign(patch, { replannedBy: who, replannedAt: now });
  if (deliveryChanged) Object.assign(patch, { deliveryUpdatedBy: who, deliveryUpdatedAt: now });
  const message = [
    replanChanged && `Usage plan re-scheduled to ${patch.replannedUsageStart ?? '?'} – ${patch.replannedUsageEnd ?? '?'}`,
    deliveryChanged && `ETD ${patch.etd ?? '—'}, ETA ${patch.eta ?? '—'}`,
    (replanChanged || noteChanged) && patch.replanNote && `Note: ${patch.replanNote}`,
  ]
    .filter(Boolean)
    .join('. ');
  return { changed: replanChanged || noteChanged || deliveryChanged, patch, message };
}

/** LEC's re-schedule and delivery form; kept by the drawer so it survives a tab switch. */
export function useDeliveryForm(req: RequisitionItem) {
  const [form, setFormState] = useState<DeliveryForm>(() => formOf(req));
  const set = (patch: Partial<DeliveryForm>) => setFormState((f) => ({ ...f, ...patch }));

  useEffect(() => {
    setFormState(formOf(req));
    // Only the delivery fields of req matter here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [req.replannedUsageStart, req.replannedUsageEnd, req.replanNote, req.etd, req.eta]);

  return { form, set };
}

export type DeliveryFormState = ReturnType<typeof useDeliveryForm>;
