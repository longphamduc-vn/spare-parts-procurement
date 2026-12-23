import type { NexacroItemInfo } from '../data/nexacroItems';
import { translator, type Translate } from '../i18n/translate';
import { statusKey } from './requisitionStatus';
import type { UserRole } from '../types/navigation';
import type { LecReviewerConfig } from '../types/personnel';
import type {
  FieldChange,
  RequisitionFeedback,
  RequisitionItem,
  RequisitionStatus,
  ReviewAction,
  ReviewEvent,
  ReviewField,
  ReviewStage,
  StageOutcome,
} from '../types/requisition';

/**
 * Review of a requisition. Every requisition goes through all steps:
 *
 *  1. Requestor submits                                   SUBMITTED, stage LEC
 *  2. LEC review (LEC <-> requestor)                      UNDER_REVIEW, stage LEC
 *       REQUEST_INFO -> FEEDBACK_PENDING -> RESUBMIT -> back to the same step
 *       APPROVE      -> stage LEADER
 *  3. Leader review: held offline, LEC enters the result  stage LEADER
 *       LEADER_DECISION APPROVE -> requestor confirms     FEEDBACK_PENDING, stage REQUESTOR_CONFIRM
 *       LEADER_DECISION CHANGES -> requestor corrects, LEC checks again and reports back (stage LEADER)
 *       CONFIRM -> stage COST          DISPUTE -> back to stage LEADER
 *  4. Cost team review, LEC in between                    stage COST
 *       COST_DECISION APPROVE -> stage LEC_CONFIRM
 *       COST_DECISION CHANGES -> requestor answers / corrects (stage COST)
 *       APPROVE at LEC_CONFIRM -> APPROVED (approval limit checked)
 *  REJECT (LEC, any open step), WITHDRAW (requestor), REASSIGN and COMMENT.
 *  UPDATE_USAGE: the requestor may move the usage dates until the goods are received, with a reason.
 *  CHANGE_CODE: requestor or LEC buys a substitute (or another code) instead, any time before the PO
 *    request is sent to EMS; the code first chosen is kept in substituteCode.
 *  MARK_OVER: LEC marks an over purchase with its common reason (MP, Setup, ...) during the LEC
 *    review or before the leader meeting, so the leader review starts prepared.
 *  RECLASSIFY: in the same steps LEC puts the requisition under another demand reason (logged).
 *  ACTIVE_CODE / QUOTE: during the LEC review, LEC asks Master Code to activate a Stop PO code and a
 *    purchaser to quote a code without a price. APPROVE at the LEC review (into the monthly appraisal)
 *    needs the code active and a price; an urgent requisition may go without the price.
 *
 * Only LEC and ADMIN act for the reviewers, never on their own request.
 * How long a step may wait is the ADMIN's overdue alert thresholds (utils/overdue.ts).
 */

export const REVIEW_FIELDS: { id: ReviewField; label: string }[] = [
  { id: 'quantity', label: 'Quantity' },
  { id: 'demandType', label: 'Demand reason' },
  { id: 'processStep', label: 'Process' },
  { id: 'lines', label: 'Lines' },
  // Id kept from when this was the EM No: stored requests name it.
  { id: 'emNo', label: 'Machine' },
  { id: 'problemDescription', label: 'Problem description' },
  { id: 'currentSituation', label: 'Line status / buffer' },
  { id: 'usage', label: 'Usage plan' },
  { id: 'substitute', label: 'Code / substitute' },
];

/** Requisition properties each review field covers. */
export const FIELD_PROPS: Record<ReviewField, (keyof RequisitionItem)[]> = {
  quantity: ['quantity'],
  demandType: ['demandType'],
  processStep: ['processStep'],
  lines: ['machineLines', 'machineLine'],
  emNo: ['machineName', 'ebomUnitCode', 'ebomAssemblyCode'],
  problemDescription: ['problemDescription'],
  currentSituation: ['currentSituation', 'bufferQuantityOnLine', 'lineRunningStatus'],
  usage: ['usageStart', 'usageEnd'],
  // Changed with CHANGE_CODE (catalog checked), not by editing fields.
  substitute: [],
};

/** The review steps in order, for the stepper. */
export const STAGES: { id: Exclude<ReviewStage, 'DONE'>; label: string; who: string }[] = [
  { id: 'LEC', label: 'LEC review', who: 'LEC ↔ requestor' },
  { id: 'LEADER', label: 'Leader review', who: 'Offline, entered by LEC' },
  { id: 'REQUESTOR_CONFIRM', label: 'Requestor confirms', who: 'Requestor' },
  { id: 'COST', label: 'Cost team review', who: 'Through LEC' },
  { id: 'LEC_CONFIRM', label: 'LEC confirms', who: 'LEC' },
];

const OPEN: readonly RequisitionStatus[] = ['SUBMITTED', 'PENDING', 'UNDER_REVIEW', 'FEEDBACK_PENDING'];
const USAGE_LOCKED: readonly RequisitionStatus[] = ['DRAFT', 'FULFILLED', 'REJECTED', 'WITHDRAWN', 'QUOTED'];

export const isOpenForReview = (s: RequisitionStatus) => OPEN.includes(s);

/** The code can change until the PO request goes to EMS. */
export const canChangeCode = (r: Pick<RequisitionItem, 'status' | 'systemRequested' | 'emsPrvNo'>) =>
  (OPEN.includes(r.status) || r.status === 'APPROVED') && !r.systemRequested && !r.emsPrvNo;

/** Current review step; older requisitions without one are derived from the status. */
export function stageOf(req: Pick<RequisitionItem, 'status' | 'reviewStage'>): ReviewStage {
  if (req.status === 'APPROVED' || req.status === 'ORDERED' || req.status === 'FULFILLED' || req.status === 'QUOTED') return 'DONE';
  return req.reviewStage ?? 'LEC';
}

/** Short label of where the requisition is, e.g. "Leader review" or "Waiting for requestor (cost team review)". */
export function reviewPosition(req: RequisitionItem, t: Translate = EN): string | undefined {
  if (!isOpenForReview(req.status)) return undefined;
  const stage = stageOf(req);
  if (req.status === 'SUBMITTED' || req.status === 'PENDING') return t('reviewRules.waitingLec');
  if (stage === 'REQUESTOR_CONFIRM') return t('reviewPanel.stage.REQUESTOR_CONFIRM');
  const label = stage === 'DONE' ? stage : t(`reviewPanel.stage.${stage}`);
  return req.status === 'FEEDBACK_PENDING' ? t('reviewRules.waitingRequestor', { stage: label.toLowerCase() }) : label;
}

export interface Actor {
  employeeId: string;
  name: string;
  role: UserRole;
}

export interface ReviewPayload {
  note?: string;
  /** REQUEST_INFO / decisions with CHANGES: fields to correct (empty = any field). */
  fields?: ReviewField[];
  /** APPROVE / LEADER_DECISION: quantity to approve (defaults to the current one). */
  approvedQty?: number;
  strategy?: RequisitionItem['procurementStrategy'];
  costSaving?: number;
  /** REASSIGN: the new reviewer. */
  reviewer?: { employeeId: string; name: string };
  /** RESUBMIT / UPDATE_USAGE: corrected values. */
  changes?: Partial<RequisitionItem>;
  /** LEADER_DECISION / COST_DECISION result. */
  outcome?: StageOutcome;
  /** LEADER_DECISION / COST_DECISION / REQUEST_INFO: whose feedback LEC enters. */
  onBehalfOf?: string;
  /** COST_DECISION: unit price agreed with the cost team. */
  unitPrice?: number;
  /** MARK_OVER: mark (true) or clear (false) the over purchase; the common reason goes in `note`. */
  overPurchase?: boolean;
  /** CHANGE_CODE: the code to buy and how it relates to the code first chosen. */
  newCode?: string;
  relation?: RequisitionItem['substituteType'];
  /** ACTIVE_CODE: new state of the Active Code request (REQUESTED with the contact, ACTIVE or REJECTED). */
  activeStatus?: 'REQUESTED' | 'ACTIVE' | 'REJECTED';
  /** ACTIVE_CODE / QUOTE: who was asked. */
  contact?: string;
  /** QUOTE: REQUESTED (purchaser mailed) or RECEIVED (with unitPrice, from EMS). */
  quoteStatus?: 'REQUESTED' | 'RECEIVED';
  /** QUOTE steps before the mail: ask the purchase team to assign, assign, RFQ in EMS, EMS status read. */
  quoteStep?: 'ASK_ASSIGN' | 'ASSIGN' | 'EMS_REQUEST' | 'EMS_STATUS';
  /** QUOTE EMS_STATUS: the price status in EMS (UP00x). */
  emsStatus?: string;
}

export interface ReviewEnv {
  now: Date;
  /** Words the refusals; English when left out. */
  t?: Translate;
  reviewers: readonly LecReviewerConfig[];
  /** Blocking problems of the corrected requisition (RESUBMIT). */
  validate?: (req: RequisitionItem) => string[];
  makeId?: () => string;
  /** Catalog lookup (CHANGE_CODE). */
  lookup?: (code: string) => NexacroItemInfo | null;
}

export type ReviewResult = { ok: true; req: RequisitionItem } | { ok: false; error: string };

const EN = translator('en');

const isReviewerRole = (role: UserRole) => role === 'LEC' || role === 'ADMIN';
const isOwner = (req: RequisitionItem, a: Actor) => Boolean(req.requestorEmployeeId) && req.requestorEmployeeId === a.employeeId;

/** Actions the actor may take on the requisition now. */
export function allowedActions(req: RequisitionItem, actor: Actor): ReviewAction[] {
  const out: ReviewAction[] = [];
  const owner = isOwner(req, actor);
  const reviewer = isReviewerRole(actor.role) && !owner;
  const stage = stageOf(req);
  if (reviewer) {
    if (req.status === 'SUBMITTED' || req.status === 'PENDING') out.push('START_REVIEW', 'REQUEST_INFO', 'APPROVE');
    if (req.status === 'UNDER_REVIEW') {
      if (stage === 'LEC' || stage === 'LEC_CONFIRM') out.push('REQUEST_INFO', 'APPROVE');
      if (stage === 'LEADER') out.push('LEADER_DECISION', 'REQUEST_INFO');
      if (stage === 'COST') out.push('COST_DECISION', 'REQUEST_INFO');
    }
    if (OPEN.includes(req.status)) out.push('REJECT', 'REASSIGN');
    if (OPEN.includes(req.status) && (stage === 'LEC' || stage === 'LEADER')) out.push('MARK_OVER', 'RECLASSIFY');
    if (OPEN.includes(req.status) && stage === 'LEC') out.push('ACTIVE_CODE', 'QUOTE');
  }
  if (owner) {
    if (req.status === 'FEEDBACK_PENDING') out.push(...(stage === 'REQUESTOR_CONFIRM' ? (['CONFIRM', 'DISPUTE'] as const) : (['RESUBMIT'] as const)));
    if (OPEN.includes(req.status)) out.push('WITHDRAW');
    if (!USAGE_LOCKED.includes(req.status)) out.push('UPDATE_USAGE');
  }
  if ((owner || reviewer) && canChangeCode(req)) out.push('CHANGE_CODE');
  if (owner || isReviewerRole(actor.role)) out.push('COMMENT');
  return out;
}

/**
 * Why the requisition cannot go into the monthly appraisal yet: the Stop PO code is not active
 * again, or there is no price (an urgent requisition may go without the price). null = ready.
 */
export function appraisalBlocker(req: RequisitionItem, t: Translate = EN): string | null {
  if (req.activeCode && req.activeCode.status !== 'ACTIVE') return t('reviewRules.blockStopPo', { code: req.code });
  if (req.quote && req.quote.status !== 'RECEIVED' && !req.urgent) return t('reviewRules.blockNoPrice', { code: req.code });
  return null;
}

/** Fields the requestor may change now (only while LEC waits for corrections). */
export function editableFields(req: RequisitionItem, actor: Actor): ReviewField[] {
  if (req.status !== 'FEEDBACK_PENDING' || stageOf(req) === 'REQUESTOR_CONFIRM' || !isOwner(req, actor)) return [];
  return req.infoRequestedFields?.length ? req.infoRequestedFields : REVIEW_FIELDS.map((f) => f.id);
}

/** Active LEC for the process with the fewest open reviews (ties: first in the list). */
export function pickReviewer(
  processStep: string | undefined,
  reviewers: readonly LecReviewerConfig[],
  openLoad: ReadonlyMap<string, number> = new Map(),
): LecReviewerConfig | undefined {
  const active = reviewers.filter((r) => r.isActive);
  const forProcess = processStep ? active.filter((r) => r.assignedProcesses.includes(processStep)) : [];
  const pool = forProcess.length ? forProcess : active;
  return [...pool].sort((a, b) => (openLoad.get(a.employeeId) ?? 0) - (openLoad.get(b.employeeId) ?? 0))[0];
}

const show = (v: unknown) => (v === undefined || v === null || v === '' ? '—' : Array.isArray(v) ? v.join(', ') : String(v));

const ACTION_TEXT: Partial<Record<ReviewAction, string>> = {
  WITHDRAW: 'Withdrawn by the requestor',
  CONFIRM: 'Requestor confirmed the leader review',
  START_REVIEW: 'LEC started the review',
};

/** Apply one review action. Returns the updated requisition or why it is not allowed. */
export function applyReview(req: RequisitionItem, action: ReviewAction, payload: ReviewPayload, actor: Actor, env: ReviewEnv): ReviewResult {
  const t = env.t ?? EN;
  const fail = (error: string): ReviewResult => ({ ok: false, error });
  if (!allowedActions(req, actor).includes(action)) {
    if (isOwner(req, actor) && ['APPROVE', 'REJECT', 'REQUEST_INFO', 'START_REVIEW', 'LEADER_DECISION', 'COST_DECISION'].includes(action)) {
      return fail(t('reviewRules.ownReq'));
    }
    if (!isOpenForReview(req.status) && action !== 'COMMENT' && action !== 'UPDATE_USAGE') {
      return fail(t('reviewRules.closed', { code: req.code, status: t(statusKey(req.status)) }));
    }
    const where = reviewPosition(req, t) ?? t(statusKey(req.status));
    return fail(t('reviewRules.notPossible', { action: action.toLowerCase().replace(/_/g, ' '), code: req.code, where }));
  }

  const nowIso = env.now.toISOString();
  const note = payload.note?.trim();
  const who = payload.onBehalfOf?.trim();
  const role: ReviewEvent['role'] = isOwner(req, actor) ? 'REQUESTOR' : actor.role === 'ADMIN' ? 'ADMIN' : 'REVIEWER';
  const id = env.makeId ?? (() => `rv-${env.now.getTime()}-${Math.random().toString(36).slice(2, 7)}`);
  const revision = req.revision ?? 1;
  const stage = stageOf(req);
  let next: RequisitionItem = { ...req, reviewStage: stage };
  const event: ReviewEvent = { id: id(), action, by: actor.name, byEmployeeId: actor.employeeId, role, at: nowIso, note, revision, stage };
  let feedback: RequisitionFeedback['actionTaken'] | null | undefined; // null = no conversation entry

  const assignIfNone = () => {
    if (!next.assignedReviewerEmployeeId) {
      next.assignedReviewer = actor.name;
      next.assignedReviewerEmployeeId = actor.employeeId;
    }
  };
  const waitForRequestor = (fields: ReviewField[] | undefined) => {
    next.status = 'FEEDBACK_PENDING';
    next.infoRequestedFields = fields;
  };
  const clearInfoRequest = () => {
    next.infoRequestedFields = undefined;
  };
  const checkQty = (qty: number, allowMore = false): string | null => {
    if (!Number.isInteger(qty) || qty <= 0) return 'Approved quantity must be a whole number above 0';
    if (!allowMore && qty > req.quantity) return `Cannot approve more than the requested ${req.quantity}`;
    if (allowMore && qty !== req.quantity && !note) return 'Give a reason for changing the quantity';
    if (!allowMore && qty < req.quantity && !note) return 'Give a reason for approving a lower quantity';
    return null;
  };

  switch (action) {
    case 'COMMENT':
      if (!note) return fail(t('reviewRules.writeComment'));
      break;

    case 'START_REVIEW':
      next.status = 'UNDER_REVIEW';
      next.reviewStage = 'LEC';
      next.assignedReviewer = actor.name;
      next.assignedReviewerEmployeeId = actor.employeeId;
      feedback = null;
      break;

    case 'REQUEST_INFO':
      if (!note) return fail(t('reviewRules.sayWhat'));
      waitForRequestor(payload.fields ?? []);
      event.fields = payload.fields ?? [];
      if (who) event.onBehalfOf = who;
      if (who) event.note = `${who}: ${note}`;
      feedback = 'REQUEST_INFO';
      assignIfNone();
      break;

    case 'RESUBMIT': {
      const allowed = new Set(editableFields(req, actor).flatMap((f) => FIELD_PROPS[f]));
      const changes = payload.changes ?? {};
      const changed = (Object.keys(changes) as (keyof RequisitionItem)[]).filter((k) => show(changes[k]) !== show(req[k]));
      const outside = changed.filter((k) => !allowed.has(k));
      if (outside.length) return fail(t('reviewRules.notAsked', { fields: outside.join(', ') }));
      if (!changed.length && !note) return fail(t('reviewRules.correctOrAnswer'));
      next = { ...next, ...changes };
      const problems = env.validate?.(next) ?? [];
      if (problems.length) return fail(t('reviewRules.fixFirst', { problems: problems.join('; ') }));
      const log: FieldChange[] = changed.map((k) => ({ revision: revision + 1, field: String(k), from: show(req[k]), to: show(changes[k]), by: actor.name, at: nowIso }));
      next.changeLog = [...(req.changeLog ?? []), ...log];
      next.revision = revision + 1;
      event.revision = revision + 1;
      if (log.length) event.note = [note, `Changed: ${log.map((c) => `${c.field} ${c.from} → ${c.to}`).join(', ')}`].filter(Boolean).join(' · ');
      clearInfoRequest();
      // Back to the step that asked: LEC checks the correction again (and reports to the leader / cost team).
      next.status = 'UNDER_REVIEW';
      feedback = 'PROVIDE_INFO';
      break;
    }

    case 'APPROVE': {
      if (stage === 'LEC_CONFIRM') {
        const qty = payload.approvedQty ?? req.approvedQuantity ?? req.quantity;
        const err = qty === (req.approvedQuantity ?? req.quantity) ? null : checkQty(qty);
        if (err) return fail(err);
        if (actor.role === 'LEC') {
          const limit = env.reviewers.find((r) => r.employeeId === actor.employeeId)?.approvalLimitUSD;
          const amount = qty * req.estimatedPrice;
          if (limit !== undefined && amount > limit) {
            return fail(t('reviewRules.aboveLimit', { amount: amount.toFixed(2), limit: limit.toFixed(2) }));
          }
        }
        next.status = 'APPROVED';
        next.reviewStage = 'DONE';
        next.approvedQuantity = qty;
        if (payload.strategy) next.procurementStrategy = payload.strategy;
        if (payload.costSaving !== undefined) next.costSavingUSD = payload.costSaving;
        next.reviewerName = actor.name;
        next.reviewerEmployeeId = actor.employeeId;
        next.reviewedAt = nowIso;
        if (note) next.reviewDecisionNotes = note;
        event.quantity = qty;
        event.note = note ?? `Approved ${qty} ${req.unit}`;
        feedback = 'APPROVE';
      } else {
        // LEC review passed: the requisition goes into the monthly appraisal (leader review).
        const blocker = appraisalBlocker(req, t);
        if (blocker) return fail(blocker);
        const qty = payload.approvedQty ?? req.quantity;
        const err = checkQty(qty);
        if (err) return fail(err);
        next.status = 'UNDER_REVIEW';
        next.reviewStage = 'LEADER';
        next.approvedQuantity = qty;
        event.quantity = qty;
        event.note = note ?? 'LEC review passed: in the monthly appraisal list';
        assignIfNone();
        feedback = undefined;
      }
      break;
    }

    case 'LEADER_DECISION':
    case 'COST_DECISION': {
      const outcome = payload.outcome;
      if (!outcome) return fail(t('reviewRules.chooseDecision'));
      if (!who) return fail(t(action === 'LEADER_DECISION' ? 'reviewRules.enterLeader' : 'reviewRules.enterCostWho'));
      if (outcome !== 'APPROVE' && !note) return fail(t(action === 'LEADER_DECISION' ? 'reviewRules.leaderFeedback' : 'reviewRules.costFeedback'));
      event.outcome = outcome;
      event.onBehalfOf = who;
      if (action === 'LEADER_DECISION') {
        const qty = payload.approvedQty ?? req.approvedQuantity ?? req.quantity;
        if (outcome === 'APPROVE') {
          const err = qty === (req.approvedQuantity ?? req.quantity) ? null : checkQty(qty, true);
          if (err) return fail(err);
          next.approvedQuantity = qty;
          event.quantity = qty;
        }
        next.leaderDecision = { outcome, by: who, enteredBy: actor.name, at: nowIso, note, quantity: outcome === 'APPROVE' ? qty : undefined };
        if (outcome === 'APPROVE') {
          next.reviewStage = 'REQUESTOR_CONFIRM';
          waitForRequestor(undefined);
        } else if (outcome === 'CHANGES') {
          waitForRequestor(payload.fields ?? []);
          event.fields = payload.fields ?? [];
        }
      } else {
        if (payload.unitPrice !== undefined && !(payload.unitPrice > 0)) return fail(t('reviewRules.priceAboveZero'));
        next.costDecision = { outcome, by: who, enteredBy: actor.name, at: nowIso, note, unitPrice: payload.unitPrice };
        if (outcome === 'APPROVE') {
          next.reviewStage = 'LEC_CONFIRM';
          if (payload.unitPrice !== undefined) next.estimatedPrice = payload.unitPrice;
        } else if (outcome === 'CHANGES') {
          waitForRequestor(payload.fields ?? []);
          event.fields = payload.fields ?? [];
        }
      }
      if (outcome === 'REJECT') {
        next.status = 'REJECTED';
        next.reviewerName = actor.name;
        next.reviewerEmployeeId = actor.employeeId;
        next.reviewedAt = nowIso;
        next.reviewDecisionNotes = `${who}: ${note}`;
      }
      const verb = outcome === 'APPROVE' ? 'approved' : outcome === 'CHANGES' ? 'asks for changes' : 'rejected';
      event.note = `${who} ${verb}${event.quantity !== undefined && outcome === 'APPROVE' ? ` ${event.quantity} ${req.unit}` : ''}${note ? `: ${note}` : ''}`;
      feedback = outcome === 'REJECT' ? 'REJECT' : outcome === 'CHANGES' ? 'REQUEST_INFO' : undefined;
      break;
    }

    case 'CONFIRM':
      clearInfoRequest();
      next.status = 'UNDER_REVIEW';
      next.reviewStage = 'COST';
      break;

    case 'DISPUTE':
      if (!note) return fail(t('reviewRules.disagree'));
      clearInfoRequest();
      next.status = 'UNDER_REVIEW';
      next.reviewStage = 'LEADER';
      feedback = 'PROVIDE_INFO';
      break;

    case 'REJECT':
      if (!note) return fail(t('reviewRules.rejectReason'));
      next.status = 'REJECTED';
      next.reviewerName = actor.name;
      next.reviewerEmployeeId = actor.employeeId;
      next.reviewedAt = nowIso;
      next.reviewDecisionNotes = note;
      feedback = 'REJECT';
      break;

    case 'WITHDRAW':
      next.status = 'WITHDRAWN';
      feedback = undefined;
      break;

    case 'REASSIGN': {
      const to = payload.reviewer;
      if (!to) return fail(t('reviewRules.chooseReviewer'));
      if (to.employeeId === req.requestorEmployeeId) return fail(t('reviewRules.requestorOwn'));
      const cfg = env.reviewers.find((r) => r.employeeId === to.employeeId);
      if (cfg && !cfg.isActive) return fail(t('reviewRules.notActiveReviewer', { name: to.name }));
      next.assignedReviewer = to.name;
      next.assignedReviewerEmployeeId = to.employeeId;
      event.reviewer = to.name;
      feedback = null;
      break;
    }

    case 'CHANGE_CODE': {
      const code = payload.newCode?.trim().toUpperCase();
      const current = (req.itemCode ?? req.code).toUpperCase();
      if (!code) return fail(t('reviewRules.chooseCode'));
      if (code === current) return fail(t('reviewRules.sameCode', { code }));
      const item = env.lookup?.(code);
      if (env.lookup && !item) return fail(t('reviewRules.notInCatalog', { code }));
      if (item && (item.interlock_stop_po || item.interlock_disuse)) return fail(t('reviewRules.cannotOrder', { code, why: item.interlock_stop_po ? 'Stop PO' : 'Disuse' }));
      const relation = payload.relation ?? 'CUSTOM';
      if (relation === 'CUSTOM' && !note) return fail(t('reviewRules.otherCodeReason'));
      const first = req.substituteCode || current;
      const back = code === first.toUpperCase();
      next.itemCode = code;
      if (item) {
        // The custom name belonged to the old code.
        next.title = item.description;
        next.estimatedPrice = item.unit_price_sp;
        next.unit = item.uom || req.unit;
        next.category = item.catalog_group || req.category;
        next.moq = item.min_order_qty || req.moq;
      }
      next.customName = undefined;
      next.substituteCode = back ? undefined : first;
      next.substituteType = back ? undefined : relation;
      next.substituteReason = back ? undefined : note;
      const log: FieldChange[] = [{ revision, field: 'itemCode', from: current, to: code, by: actor.name, at: nowIso }];
      next.changeLog = [...(req.changeLog ?? []), ...log];
      event.note = `Code ${current} → ${code}${back ? ' (back to the code first chosen)' : ''}${note ? `. Reason: ${note}` : ''}`;
      feedback = undefined;
      break;
    }

    case 'MARK_OVER': {
      const over = payload.overPurchase ?? true;
      if (over && !note) return fail(t('reviewRules.overReason'));
      if (!over && !req.overPurchase) return fail(t('reviewRules.notOver', { code: req.code }));
      next.overPurchase = over || undefined;
      next.overPurchaseReason = over ? note : undefined;
      event.note = over ? `Over purchase: ${note}` : 'Over purchase mark cleared';
      feedback = null;
      break;
    }

    case 'ACTIVE_CODE': {
      const st = payload.activeStatus;
      if (!st) return fail(t('reviewRules.chooseActiveStep'));
      if (!req.activeCode && st !== 'REQUESTED') return fail(t('reviewRules.noActiveRequest', { code: req.code }));
      if (st === 'REQUESTED' && !payload.contact?.trim()) return fail(t('reviewRules.chooseMaster'));
      if (st === 'REJECTED' && !note) return fail(t('reviewRules.masterRefused'));
      const cur = req.activeCode;
      next.activeCode =
        st === 'REQUESTED'
          ? { ...cur, status: st, contact: payload.contact!.trim(), requestedAt: nowIso, by: actor.name, resolvedAt: undefined, note }
          : { ...cur, status: st, resolvedAt: nowIso, by: actor.name, note };
      event.note = [st === 'REQUESTED' ? `Active Code requested from ${payload.contact}` : st === 'ACTIVE' ? 'Code active again' : 'Active Code refused', note]
        .filter(Boolean)
        .join(' · ');
      assignIfNone();
      feedback = null;
      break;
    }

    case 'QUOTE': {
      const st = payload.quoteStatus;
      const step = payload.quoteStep;
      const q = req.quote ?? { status: 'NEEDED' as const };
      if (step === 'ASK_ASSIGN') {
        if (!payload.contact?.trim()) return fail(t('reviewRules.chooseTeam'));
        next.quote = { ...q, assignAskedAt: nowIso, assignAskedFrom: payload.contact.trim(), by: actor.name };
        event.note = `Asked ${payload.contact} to assign a purchaser`;
      } else if (step === 'ASSIGN') {
        if (!payload.contact?.trim()) return fail(t('reviewRules.choosePurchaser'));
        next.quote = { ...q, purchaser: payload.contact.trim(), by: actor.name };
        event.note = `Purchaser ${payload.contact} assigned`;
      } else if (step === 'EMS_REQUEST') {
        if (!q.purchaser) return fail(t('reviewRules.assignBeforeEms'));
        next.quote = { ...q, emsRequestedAt: nowIso, by: actor.name };
        event.note = 'RFQ requested in EMS';
      } else if (step === 'EMS_STATUS') {
        if (!payload.emsStatus) return fail(t('reviewRules.noEmsStatus'));
        next.quote = { ...q, emsStatus: payload.emsStatus, checkedAt: nowIso };
        event.note = `EMS price status ${payload.emsStatus}`;
      } else if (!st) return fail(t('reviewRules.chooseQuoteStep'));
      else if (st === 'REQUESTED') {
        if (!payload.contact?.trim()) return fail(t('reviewRules.assignPurchaser'));
        next.quote = { ...req.quote, status: st, purchaser: payload.contact.trim(), requestedAt: nowIso, by: actor.name, note };
        event.note = [`Price requested from ${payload.contact}`, note].filter(Boolean).join(' · ');
      } else {
        const price = payload.unitPrice;
        if (price === undefined || !Number.isFinite(price) || price <= 0) return fail(t('reviewRules.enterPrice'));
        next.quote = { ...req.quote, status: st, unitPrice: price, receivedAt: nowIso, by: actor.name, note };
        if (req.registeredUnitPrice === undefined) next.registeredUnitPrice = req.estimatedPrice;
        next.estimatedPrice = price;
        event.note = [`Quoted ${price} ${req.currency}/${req.unit}`, note].filter(Boolean).join(' · ');
      }
      assignIfNone();
      feedback = null;
      break;
    }

    case 'RECLASSIFY': {
      // LEC's reason group (the requestor's demand reason stays as entered).
      if (payload.changes && 'reasonGroup' in payload.changes) {
        // An empty group clears the one set (the appraisal grid's empty cell); with none set there is nothing to do.
        const group = payload.changes.reasonGroup?.trim() ?? '';
        if (!group && !req.reasonGroup) return fail(t('reviewRules.chooseGroup'));
        if (group && group === req.reasonGroup) return fail(t('reviewRules.sameGroup', { code: req.code }));
        next.reasonGroup = group || undefined;
        next.changeLog = [...(req.changeLog ?? []), { revision, field: 'reasonGroup', from: show(req.reasonGroup), to: show(group), by: actor.name, at: nowIso }];
        event.note = [`Reason group ${show(req.reasonGroup)} → ${show(group)}`, note].filter(Boolean).join(' · ');
        feedback = null;
        break;
      }
      const to = payload.changes?.demandType?.trim();
      if (!to) return fail(t('reviewRules.chooseReason'));
      if (to === req.demandType) return fail(t('reviewRules.sameReason', { code: req.code }));
      next.demandType = to;
      next.changeLog = [...(req.changeLog ?? []), { revision, field: 'demandType', from: show(req.demandType), to, by: actor.name, at: nowIso }];
      event.note = [`Demand reason ${show(req.demandType)} → ${to}`, note].filter(Boolean).join(' · ');
      feedback = null;
      break;
    }

    case 'UPDATE_USAGE': {
      if (!note) return fail(t('reviewRules.usageReason'));
      const start = payload.changes?.usageStart ?? req.usageStart;
      const end = payload.changes?.usageEnd ?? req.usageEnd;
      if (!start || !end) return fail(t('reviewRules.usageRequired'));
      if (end < start) return fail(t('reviewRules.usageOrder'));
      if (start < nowIso.slice(0, 10)) return fail(t('reviewRules.usagePast'));
      const log: FieldChange[] = (['usageStart', 'usageEnd'] as const)
        .filter((k) => show(k === 'usageStart' ? start : end) !== show(req[k]))
        .map((k) => ({ revision, field: k, from: show(req[k]), to: k === 'usageStart' ? start : end, by: actor.name, at: nowIso }));
      if (!log.length) return fail(t('reviewRules.usageSame'));
      next.usageStart = start;
      next.usageEnd = end;
      next.changeLog = [...(req.changeLog ?? []), ...log];
      event.note = `Usage plan ${show(req.usageStart)} – ${show(req.usageEnd)} → ${start} – ${end}. Reason: ${note}`;
      feedback = undefined;
      break;
    }
  }

  next.reviewHistory = [...(req.reviewHistory ?? []), event];
  if (feedback !== null) {
    next.feedbacks = [
      ...(req.feedbacks ?? []),
      {
        id: `fb-${event.id}`,
        author: actor.name,
        employeeId: actor.employeeId,
        role,
        message: event.note ?? ACTION_TEXT[action] ?? action,
        timestamp: nowIso,
        actionTaken: feedback,
      },
    ];
  }
  // Keep the price the requestor registered with once it is replaced (cost team price, code change).
  if (next.estimatedPrice !== req.estimatedPrice && next.registeredUnitPrice === undefined) next.registeredUnitPrice = req.estimatedPrice;
  return { ok: true, req: next };
}
