import type { RequisitionFeedback, RequisitionItem } from '../types/requisition';

export interface BatchActor {
  name: string;
  employeeId?: string;
}

/** What a batch action does to one requisition: its fields and the note left in its feedback. */
export type BatchChange = (r: RequisitionItem) => { patch: Partial<RequisitionItem>; message: string };

/** One LEC batch action: each selected requisition gets the change and a reviewer note; the rest stay as they are. */
export function applyBatchNote(
  requisitions: RequisitionItem[],
  ids: readonly string[],
  actor: BatchActor,
  kind: string,
  actionTaken: RequisitionFeedback['actionTaken'],
  change: BatchChange,
  nowIso = new Date().toISOString(),
): RequisitionItem[] {
  const selected = new Set(ids);
  return requisitions.map((r) => {
    if (!selected.has(r.id)) return r;
    const { patch, message } = change(r);
    const note: RequisitionFeedback = {
      id: `fb-batch-${kind}-${Date.parse(nowIso)}-${r.id}`,
      author: actor.name,
      employeeId: actor.employeeId,
      role: 'REVIEWER',
      message,
      timestamp: nowIso,
      actionTaken,
    };
    return { ...r, ...patch, feedbacks: [...(r.feedbacks ?? []), note] };
  });
}
