import type { Translate } from '../../i18n/translate';
import type { RequisitionItem, ReviewField, ReviewStage } from '../../types/requisition';

export const fmt = (iso?: string) => (iso ? iso.slice(0, 16).replace('T', ' ') : '—');

/** LEC's last question to the requestor, from the review history or an older feedback. */
export function lastAskOf(req: RequisitionItem): { by: string; at: string; note?: string; fields?: ReviewField[] } | undefined {
  const fromHistory = [...(req.reviewHistory ?? [])].reverse().find((e) => e.action === 'REQUEST_INFO' || e.outcome === 'CHANGES');
  const fromFeedback = [...(req.feedbacks ?? [])].reverse().find((f) => f.actionTaken === 'REQUEST_INFO');
  if (fromHistory && (!fromFeedback || fromHistory.at >= fromFeedback.timestamp)) {
    return { by: fromHistory.by, at: fromHistory.at, note: fromHistory.note, fields: fromHistory.fields };
  }
  return fromFeedback ? { by: fromFeedback.author, at: fromFeedback.timestamp, note: fromFeedback.message, fields: req.infoRequestedFields } : undefined;
}

export function rejectionReasonOf(req: RequisitionItem): string | undefined {
  if (req.status !== 'REJECTED') return undefined;
  return (
    req.reviewDecisionNotes ||
    [...(req.reviewHistory ?? [])].reverse().find((e) => e.action === 'REJECT' || e.outcome === 'REJECT')?.note ||
    [...(req.feedbacks ?? [])].reverse().find((f) => f.actionTaken === 'REJECT')?.message
  );
}

export interface TimelineEntry {
  id: string;
  at: string;
  by: string;
  title: string;
  stageText?: string;
  revision?: number;
  quantity?: number;
  reviewer?: string;
  fields?: ReviewField[];
  onBehalfOf?: string;
  note?: string;
}

/** Review history and older feedbacks (those not already in the history), oldest first. */
export function timelineOf(req: RequisitionItem, t: Translate): TimelineEntry[] {
  const stageLabel = (st: ReviewStage) => t(`reviewPanel.stage.${st}`);
  const historyFeedbackIds = new Set((req.reviewHistory ?? []).map((e) => `fb-${e.id}`));
  return [
    ...(req.reviewHistory ?? []).map((e) => ({
      id: e.id,
      at: e.at,
      by: e.by,
      title: t(`reviewPanel.action.${e.action}`),
      stageText: e.stage && e.action !== 'COMMENT' && e.action !== 'UPDATE_USAGE' ? stageLabel(e.stage) : undefined,
      revision: e.revision && e.action === 'RESUBMIT' ? e.revision : undefined,
      quantity: e.quantity,
      reviewer: e.reviewer,
      fields: e.fields,
      onBehalfOf: e.onBehalfOf && e.action !== 'LEADER_DECISION' && e.action !== 'COST_DECISION' ? e.onBehalfOf : undefined,
      note: e.note,
    })),
    ...(req.feedbacks ?? [])
      .filter((fb) => !historyFeedbackIds.has(fb.id))
      .map((fb) => ({
        id: fb.id,
        at: fb.timestamp,
        by: fb.author,
        title: t(`reviewPanel.action.${fb.actionTaken ?? 'COMMENT'}`, t('reviewPanel.action.COMMENT')),
        note: fb.message,
      })),
  ].sort((a, b) => a.at.localeCompare(b.at));
}
