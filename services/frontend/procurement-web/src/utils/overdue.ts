import type { RequisitionItem } from '../types';
import { isPurchase } from './requisitionPurpose';

/**
 * Overdue alerts (docs/plans/permissions-plan.md, section 4): a step that waits longer than
 * the ADMIN's threshold warns whoever must act. Shown in the app and as a Windows notification.
 */
export interface OverduePolicy {
  /** Waiting for the LEC check (submitted / under review), hours. 0 = no alert. */
  lecReviewHours: number;
  /** Waiting for the requestor's answer (feedback asked), hours. */
  feedbackHours: number;
  /** Approved but no PO yet, days. */
  poDays: number;
  /** Ordered and the ETA is this many days past, days. */
  etaGraceDays: number;
}

export const DEFAULT_OVERDUE_POLICY: OverduePolicy = { lecReviewHours: 24, feedbackHours: 48, poDays: 7, etaGraceDays: 1 };

export type OverdueKind = 'LEC_REVIEW' | 'FEEDBACK' | 'PO' | 'ETA';

export interface OverdueAlert {
  /** Stable while the requisition waits at the same step: a notification is shown once. */
  id: string;
  requisitionId: string;
  kind: OverdueKind;
  /** Who must act: the LEC, or the requestor. */
  audience: 'LEC' | 'REQUESTOR';
  /** Since when the step waits (ISO). */
  since: string;
  hours: number;
  title: string;
  message: string;
}

const HOUR = 3600 * 1000;

/** When the requisition reached its current step: its last review event, or its creation. */
export function waitingSince(r: RequisitionItem): string {
  const events = r.reviewHistory ?? [];
  return events.length ? events[events.length - 1].at : r.createdAt;
}

const KIND_TEXT: Record<OverdueKind, string> = {
  LEC_REVIEW: 'waits for the LEC check',
  FEEDBACK: "waits for the requestor's answer",
  PO: 'is approved and waits for a PO',
  ETA: 'is past its ETA',
};

/** Alerts of ``requisitions`` at ``now`` (ms), for the given audience (both when omitted). */
export function overdueAlerts(
  requisitions: RequisitionItem[],
  policy: OverduePolicy,
  now: number,
  audience?: { lec: boolean; requestorEmployeeId?: string },
): OverdueAlert[] {
  const out: OverdueAlert[] = [];
  for (const r of requisitions) {
    let kind: OverdueKind | null = null;
    let limitHours = 0;
    let since = waitingSince(r);
    if (r.status === 'SUBMITTED' || r.status === 'UNDER_REVIEW' || r.status === 'PENDING') {
      kind = 'LEC_REVIEW';
      limitHours = policy.lecReviewHours;
    } else if (r.status === 'FEEDBACK_PENDING') {
      kind = 'FEEDBACK';
      limitHours = policy.feedbackHours;
    } else if (r.status === 'APPROVED' && isPurchase(r)) {
      kind = 'PO';
      limitHours = policy.poDays * 24;
    } else if (r.status === 'ORDERED' && r.eta) {
      kind = 'ETA';
      limitHours = policy.etaGraceDays * 24;
      since = `${r.eta}T23:59:59`;
    }
    if (!kind || limitHours <= 0) continue;
    const start = new Date(since).getTime();
    if (Number.isNaN(start)) continue;
    const hours = (now - start) / HOUR;
    if (hours < limitHours) continue;
    const who: OverdueAlert['audience'] = kind === 'FEEDBACK' ? 'REQUESTOR' : 'LEC';
    if (audience) {
      const mine = !!audience.requestorEmployeeId && r.requestorEmployeeId === audience.requestorEmployeeId;
      // ETA past: the requestor waits for the part too.
      const wanted = who === 'LEC' ? audience.lec || (kind === 'ETA' && mine) : mine;
      if (!wanted) continue;
    }
    const name = r.code || r.id;
    out.push({
      id: `${r.id}:${kind}:${since}`,
      requisitionId: r.id,
      kind,
      audience: who,
      since,
      hours: Math.floor(hours),
      title: `${name} ${KIND_TEXT[kind]}`,
      message: `${r.title} — ${Math.floor(hours)} h (limit ${limitHours} h)`,
    });
  }
  return out.sort((a, b) => b.hours - a.hours);
}
