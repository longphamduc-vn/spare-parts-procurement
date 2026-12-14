import { lookupQCode, type NexacroItemInfo } from '../../data/nexacroItems';
import type { RequisitionItem, ReviewAction, ReviewField, StageOutcome } from '../../types/requisition';
import { checkLine, lineFromRequisition, type LineIssue } from '../../utils/purchasePrep';
import type { ReviewPayload } from '../../utils/review';

/** Which decision form of the review panel is open. */
export type DecisionMode = 'REQUEST_INFO' | 'APPROVE' | 'REJECT' | 'REASSIGN' | 'LEADER' | 'COST' | 'DISPUTE' | null;

/** The open decision form. The note carries over when the reviewer switches forms. */
export interface DecisionForm {
  mode: DecisionMode;
  note: string;
  fields: ReviewField[];
  approvedQty: number;
  outcome: StageOutcome;
  onBehalfOf: string;
  unitPrice: string;
  reviewerId: string;
}

export type SetDecisionForm = (patch: Partial<DecisionForm>) => void;

/** Runs a review action; false when it was refused (the panel shows why). */
export type RunReview = (action: ReviewAction, payload: ReviewPayload, done: string) => boolean;

export const decisionReducer = (state: DecisionForm, patch: Partial<DecisionForm>): DecisionForm => ({ ...state, ...patch });

export const initialDecision = (approvedQty: number): DecisionForm => ({
  mode: null,
  note: '',
  fields: [],
  approvedQty,
  outcome: 'APPROVE',
  onBehalfOf: '',
  unitPrice: '',
  reviewerId: '',
});

/** Actions that show the LEC decision bar. */
export const LEC_DECISIONS: readonly ReviewAction[] = ['START_REVIEW', 'REQUEST_INFO', 'APPROVE', 'LEADER_DECISION', 'COST_DECISION', 'REJECT', 'REASSIGN'];

/** What a done action clears; the reviewer choice and approved quantity stay. */
export const AFTER_RUN: Partial<DecisionForm> = { mode: null, note: '', fields: [], onBehalfOf: '', unitPrice: '', outcome: 'APPROVE' };

/** Same checks as the registration form, limited to the fields LEC asked about. */
export function fieldIssuesOf(
  line: RequisitionItem,
  item: NexacroItemInfo | null,
  editable: readonly ReviewField[],
  ctx: Pick<Parameters<typeof checkLine>[2], 'demandReasons' | 'linkProblems'>,
): LineIssue[] {
  const check = checkLine(lineFromRequisition(line), item, { openRequisitions: [], ...ctx, lookup: lookupQCode });
  return check.issues.filter((i) => i.field && (editable as string[]).includes(i.field));
}
