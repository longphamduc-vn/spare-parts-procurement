import type { NexacroItemInfo } from '../data/nexacroItems';
import type { DemandReasonConfig, RequisitionItem, RequisitionStatus } from '../types/requisition';
import type { UserRole } from '../types/navigation';
import type { PrepLineFields, PurchasePrepItem } from '../types/replenishment';
import { PurchaseScope, roundToMoq, sameScope } from './replenishment';
import { checkUsagePlan } from './progress';
import { ANY_PROCESS, isAnyProcess } from './masterData';
import { upStatusLabel } from './qcodeStatusLabels';
import { hasPrice } from './qcodeVerdict';
import { justificationIssues, purchaseReasonOf } from './purchaseReasons';

export type CheckLevel = 'BLOCK' | 'WARN' | 'OK';

/** Form field an issue belongs to, so the form can mark it. */
export type PrepField =
  | 'item'
  | 'team'
  | 'quantity'
  | 'demandType'
  | 'purchaseReason'
  | 'whyNew'
  | 'reference'
  | 'urgent'
  | 'processStep'
  | 'lines'
  | 'problemDescription'
  | 'currentSituation'
  | 'usage'
  | 'neededBy'
  | 'spq'
  | 'substitute'
  | 'quotePurpose'
  | 'quoteDueDate'
  | 'chemical'
  | 'specOrder'
  | 'viDescription';

export interface LineIssue {
  level: Exclude<CheckLevel, 'OK'>;
  /** English text (exports, logs, tests); the screen shows the translation of `key` with `vars`. */
  message: string;
  key?: string;
  vars?: Record<string, string | number>;
  field?: PrepField;
  /** Quantity that resolves the issue, when it can be fixed automatically. */
  fixQty?: number;
}

export interface LineCheck {
  level: CheckLevel;
  issues: LineIssue[];
}

export interface CheckContext {
  /**
   * Open requisitions with their scope; only the same team + process counts as a duplicate.
   * With quantity and status they are also counted when requests are combined to reach MOQ.
   */
  openRequisitions: readonly OpenRequisitionScope[];
  /** All cart lines, to spot two lines for the same purchase. */
  cartLines?: readonly PurchasePrepItem[];
  demandReasons: readonly DemandReasonConfig[];
  leadTimeFor?: (code: string) => number | undefined;
  today?: Date;
  /** Disagreements with Settings (team -> process -> lines); they block the line. */
  linkProblems?: (scope: { team?: string; processStep?: string; lines?: readonly string[] }) => { field: PrepField; message: string }[];
  /**
   * Whether the code, or a substitute of it, is registered in the process's equipment parts (EBOM);
   * undefined while unknown. An unregistered code only warns.
   */
  ebomRegistered?: (code: string, process: string) => boolean | undefined;
  /** Catalog lookup, to check substitute codes. */
  lookup?: (code: string) => NexacroItemInfo | null;
  /** Processes the requestor may register for (own process + ANY); undefined = no limit (admin). */
  allowedProcesses?: readonly string[];
}

export type OpenRequisitionScope = PurchaseScope & { code: string; quantity?: number; status?: RequisitionStatus };

/**
 * Processes a user may register purchases for: a requestor only for their own process
 * or for "any process"; admin for every process (undefined = no limit).
 */
export function requestableProcesses(role: UserRole, ownProcess: string): string[] | undefined {
  if (role === 'ADMIN' || (role === 'LEC' && isAnyProcess(ownProcess))) return undefined;
  return ownProcess && !isAnyProcess(ownProcess) ? [ownProcess, ANY_PROCESS] : [ANY_PROCESS];
}

/** Requisitions not ordered yet: their quantities can still be combined into one PO. */
export const POOLABLE_STATUSES: readonly RequisitionStatus[] = ['SUBMITTED', 'UNDER_REVIEW', 'FEEDBACK_PENDING', 'PENDING', 'APPROVED'];

/** Another request for the same code (cart line or requisition not ordered yet). */
export interface PoolPeer {
  /** Requisition code, or "prep" for a line still in purchase prep. */
  ref: string;
  quantity: number;
  team?: string;
  processStep?: string;
  status?: RequisitionStatus;
}

export interface MoqPool {
  moq: number;
  quantity: number;
  /** This request plus every peer. */
  total: number;
  /** Total rounded up to a multiple of MOQ. */
  roundedTotal: number;
  peers: PoolPeer[];
}

/**
 * A request that does not meet MOQ on its own (quantity not a multiple of MOQ), while all
 * requests for the code together reach it. The requestor cannot know about the other
 * requests, so LEC decides at review (combine, round up or keep). Null when it does not apply.
 */
export function moqPool(quantity: number, moq: number, peers: readonly PoolPeer[]): MoqPool | null {
  if (moq <= 1 || !(quantity > 0) || quantity % moq === 0) return null;
  const counted = peers.filter((p) => p.quantity > 0);
  if (!counted.length) return null;
  const total = quantity + counted.reduce((s, p) => s + p.quantity, 0);
  if (total < moq) return null;
  return { moq, quantity, total, roundedTotal: roundToMoq(total, moq), peers: counted };
}

/** Other requests for the same code: cart lines and requisitions that are not ordered yet. */
export function poolPeers(line: Pick<PurchasePrepItem, 'id' | 'itemCode'>, ctx: Pick<CheckContext, 'cartLines' | 'openRequisitions'>): PoolPeer[] {
  const prep = (ctx.cartLines ?? [])
    .filter((l) => l.id !== line.id && l.itemCode === line.itemCode)
    .map((l) => ({ ref: 'prep', quantity: l.quantity, team: l.team, processStep: l.processStep }));
  const open = ctx.openRequisitions
    .filter((r) => r.itemCode === line.itemCode && r.quantity !== undefined && (!r.status || POOLABLE_STATUSES.includes(r.status)))
    .map((r) => ({ ref: r.code, quantity: r.quantity!, team: r.team, processStep: r.processStep, status: r.status }));
  return [...prep, ...open];
}

/** A submitted requisition as a cart line, to re-run the registration checks on it (review resubmission). */
export function lineFromRequisition(r: RequisitionItem): PurchasePrepItem {
  return {
    id: r.id,
    itemCode: r.itemCode ?? r.code,
    team: r.team ?? '',
    quantity: r.quantity,
    source: 'MANUAL',
    addedBy: r.requestorEmployeeId ?? '',
    addedAt: r.createdAt,
    purpose: r.purpose,
    quotePurpose: r.quotePurpose,
    quoteDueDate: r.quoteDueDate,
    demandType: r.demandType,
    purchaseReason: r.purchaseReason,
    whyNew: r.whyNew,
    whyNewNote: r.whyNewNote,
    referenceNo: r.referenceNo,
    processStep: r.processStep,
    machineLines: r.machineLines?.length ? r.machineLines : r.machineLine ? [r.machineLine] : [],
    machineName: r.machineName,
    problemDescription: r.problemDescription,
    currentSituation: r.currentSituation,
    lineRunningStatus: r.lineRunningStatus,
    bufferQuantityOnLine: r.bufferQuantityOnLine,
    usageStart: r.usageStart,
    usageEnd: r.usageEnd,
    spq: r.spq,
    substituteType: r.substituteType,
    substituteCode: r.substituteCode,
    substituteReason: r.substituteReason,
    quantityFormula: r.quantityLogicText,
  };
}

/** Lines of a cart item, including the single line stored by older carts. */
export function linesOf(line: PrepLineFields): string[] {
  if (line.machineLines && line.machineLines.length) return line.machineLines;
  return line.machineLine ? [line.machineLine] : [];
}

export const MIN_PROBLEM_LENGTH = 10;

/** Fields every requisition needs, as on the full registration form. */
export const REQUIRED_FIELDS: { field: PrepField; check: (l: PurchasePrepItem) => boolean; message: string; key: string }[] = [
  { field: 'processStep', check: (l) => Boolean(l.processStep), message: 'Process is required', key: 'purchasePrep.issue.processRequired' },
  { field: 'lines', check: (l) => linesOf(l).length > 0, message: 'Select at least one line', key: 'purchasePrep.issue.linesRequired' },
  { field: 'problemDescription', check: (l) => Boolean(l.problemDescription?.trim()), message: 'Problem description is required', key: 'purchasePrep.issue.problemRequired' },
  { field: 'currentSituation', check: (l) => Boolean(l.currentSituation?.trim()), message: 'Line status / buffer stock is required', key: 'purchasePrep.issue.situationRequired' },
];

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** Validate one cart line. BLOCK lines cannot be submitted; WARN lines can. */
/** The code has no usable price: a purchaser must quote it. */
export const needsQuote = (item: NexacroItemInfo): boolean =>
  !hasPrice(item.unit_price_status_code) || !(item.unit_price_sp > 0);

type IssueText = [message: string, key?: string, vars?: LineIssue['vars']];

const levelOf = (issues: readonly LineIssue[]): CheckLevel =>
  issues.some((i) => i.level === 'BLOCK') ? 'BLOCK' : issues.length ? 'WARN' : 'OK';

type Block = (field: PrepField | undefined, ...text: IssueText) => void;

/** The requestor's process right, then team -> process -> lines as Settings links them. */
/**
 * What the purchaser quotes from (the quote mail's columns), on every line LEC asks a price for:
 * quote lines and purchases of a code without a price. The drawings' sender is optional.
 */
function quoteSpecIssues(line: PurchasePrepItem, block: Block): void {
  const spec = line.quoteSpec ?? {};
  if (!spec.chemical) block('chemical', 'Say whether the part is a chemical', 'quoteOnly.issue.chemicalRequired');
  if (!spec.specOrder) block('specOrder', 'Say whether it is a standard item or a special spec', 'quoteOnly.issue.specOrderRequired');
  if (!spec.viDescription?.trim()) block('viDescription', 'The Vietnamese name, use, material and specifications are required', 'quoteOnly.issue.viRequired');
}

function scopeIssues(line: PurchasePrepItem, ctx: CheckContext, block: Block): void {
  if (line.processStep && ctx.allowedProcesses && !ctx.allowedProcesses.includes(line.processStep)) {
    const own = ctx.allowedProcesses.filter((p) => !isAnyProcess(p));
    block(
      'processStep',
      `You can only request for ${own.length ? `${own.join(', ')} or ` : ''}any process`,
      own.length ? 'purchasePrep.issue.processOwnOrAny' : 'purchasePrep.issue.processAnyOnly',
      { processes: own.join(', ') },
    );
  }
  for (const p of ctx.linkProblems?.({ team: line.team, processStep: line.processStep, lines: linesOf(line) }) ?? []) {
    block(p.field, p.message);
  }
}

/**
 * A line that only asks for a price: nothing is bought, so no reason, usage plan, urgency or
 * substitute; it needs why the price is asked for and by when. MOQ only warns.
 */
export function checkQuoteLine(line: PurchasePrepItem, item: NexacroItemInfo | null, ctx: CheckContext): LineCheck {
  const issues: LineIssue[] = [];
  const block = (field: PrepField | undefined, ...[message, key, vars]: IssueText) => issues.push({ level: 'BLOCK', field, message, key, vars });
  const warn = (field: PrepField | undefined, [message, key, vars]: IssueText, fixQty?: number) => issues.push({ level: 'WARN', field, message, key, vars, fixQty });
  if (!item) {
    block('item', 'Q-Code not found in the catalog', 'purchasePrep.issue.notInCatalog');
    return { level: 'BLOCK', issues };
  }
  if (item.interlock_disuse) warn('item', ['Disuse / EOL: the code may no longer be sold', 'quoteOnly.issue.disuse']);
  if (!(line.quantity > 0)) block('quantity', 'Quantity must be greater than 0', 'purchasePrep.issue.qtyPositive');
  else if (!Number.isInteger(line.quantity)) block('quantity', 'Quantity must be a whole number', 'purchasePrep.issue.qtyWhole');
  if (!line.quotePurpose) block('quotePurpose', 'Say why the price is asked for', 'quoteOnly.issue.purposeRequired');
  const today = isoDay(ctx.today ?? new Date());
  if (!line.quoteDueDate) block('quoteDueDate', 'The day the price is needed by is required', 'quoteOnly.issue.dueRequired');
  else if (line.quoteDueDate < today) block('quoteDueDate', 'The day the price is needed by is in the past', 'quoteOnly.issue.duePast');
  quoteSpecIssues(line, block);
  // Where it is used is optional on a quote line; what is given still follows Settings.
  scopeIssues(line, ctx, block);
  const moq = item.min_order_qty || 1;
  if (line.quantity > 0 && line.quantity % moq !== 0) warn('quantity', [`Not a multiple of MOQ ${moq}`, 'purchasePrep.issue.moqMultiple', { moq }], roundToMoq(line.quantity, moq));
  if (!needsQuote(item)) warn('item', ['The code already has a price in EMS: a new quote is asked anyway', 'quoteOnly.issue.hasPrice']);
  return { level: levelOf(issues), issues };
}

export function checkLine(line: PurchasePrepItem, item: NexacroItemInfo | null, ctx: CheckContext): LineCheck {
  if (line.purpose === 'QUOTE_ONLY') return checkQuoteLine(line, item, ctx);
  const issues: LineIssue[] = [];
  const block = (field: PrepField | undefined, ...[message, key, vars]: IssueText) => issues.push({ level: 'BLOCK', field, message, key, vars });
  const warn = (field: PrepField | undefined, [message, key, vars]: IssueText, fixQty?: number) =>
    issues.push({ level: 'WARN', field, message, key, vars, fixQty });
  if (!item) {
    block('item', 'Q-Code not found in the catalog', 'purchasePrep.issue.notInCatalog');
    return { level: 'BLOCK', issues };
  }
  const today = isoDay(ctx.today ?? new Date());

  // Stop PO: still registered; LEC asks Master Code to activate the code again (Active Code).
  if (item.interlock_stop_po) warn('item', ['Stop PO: LEC requests Active Code from Master Code before the monthly appraisal', 'purchasePrep.issue.stopPo']);
  if (item.interlock_disuse) block('item', 'Disuse / EOL interlock: change to a substitute code', 'purchasePrep.issue.disuse');

  // Quantity
  if (!(line.quantity > 0)) block('quantity', 'Quantity must be greater than 0', 'purchasePrep.issue.qtyPositive');
  else if (!Number.isInteger(line.quantity)) block('quantity', 'Quantity must be a whole number', 'purchasePrep.issue.qtyWhole');

  if (line.urgent && !line.urgentReason?.trim()) block('urgent', 'Say why it is urgent', 'purchasePrep.issue.urgentReason');

  // Reason
  if (!line.demandType) block('demandType', 'Demand type is required', 'purchasePrep.issue.reasonRequired');
  else if (!ctx.demandReasons.some((r) => r.code === line.demandType)) block('demandType', `Demand type ${line.demandType} is not configured`, 'purchasePrep.issue.reasonUnknown', { reason: line.demandType });

  issues.push(...justificationIssues(line));

  for (const f of REQUIRED_FIELDS) {
    if (!f.check(line)) block(f.field, f.message, f.key);
  }
  const problem = line.problemDescription?.trim() ?? '';
  if (problem && problem.length < MIN_PROBLEM_LENGTH) block('problemDescription', `Describe the problem in at least ${MIN_PROBLEM_LENGTH} characters`, 'purchasePrep.issue.problemShort', { count: MIN_PROBLEM_LENGTH });
  if (line.bufferQuantityOnLine !== undefined && line.bufferQuantityOnLine < 0) block('currentSituation', 'Buffer on line cannot be negative', 'purchasePrep.issue.bufferNegative');

  scopeIssues(line, ctx, block);
  const process = line.processStep && !isAnyProcess(line.processStep) ? line.processStep : '';
  if (process && ctx.ebomRegistered?.(item.item_code, process) === false) {
    warn('item', [`Not registered in the equipment parts (EBOM) of ${process}: register it there first`, 'purchasePrep.issue.notInEbom', { process }]);
  }

  // Dates
  for (const issue of checkUsagePlan(line.usageStart, line.usageEnd, ctx.leadTimeFor?.(item.item_code), ctx.today)) {
    issues.push({ ...issue, field: 'usage' });
  }
  if (line.usageStart && line.usageStart < today) block('usage', 'Usage start is in the past', 'purchasePrep.issue.usagePast');
  if (line.neededBy) {
    if (line.neededBy < today) block('neededBy', 'Needed-by date is in the past', 'purchasePrep.issue.neededPast');
    else if (line.usageStart && line.neededBy > line.usageStart) warn('neededBy', ['Needed-by date is after the usage start', 'purchasePrep.issue.neededAfterUsage']);
  }

  // Packaging (MPQ is not checked at registration)
  const moq = item.min_order_qty || 1;
  if (line.quantity > 0 && line.quantity % moq !== 0) {
    const pool = moqPool(line.quantity, moq, poolPeers({ id: line.id, itemCode: item.item_code }, ctx));
    if (pool) {
      const n = pool.peers.length;
      warn('quantity', [
        `Not a multiple of MOQ ${moq} on its own; with ${n} other request${n > 1 ? 's' : ''} for this code the total is ${pool.total}: LEC reviews them together`,
        'purchasePrep.issue.moqPool',
        { moq, count: n, total: pool.total },
      ]);
    } else {
      warn('quantity', [`Not a multiple of MOQ ${moq}`, 'purchasePrep.issue.moqMultiple', { moq }], roundToMoq(line.quantity, moq));
    }
  }
  if (line.spq !== undefined && line.spq < 0) block('spq', 'SPQ cannot be negative', 'purchasePrep.issue.spqNegative');
  else if (line.spq && line.quantity > 0 && line.quantity % line.spq !== 0) warn('spq', [`Not a multiple of SPQ ${line.spq}`, 'purchasePrep.issue.spqMultiple', { spq: line.spq }], roundToMoq(line.quantity, line.spq));

  // Code change: the line buys itemCode instead of substituteCode (the code first chosen).
  if (line.substituteType) {
    const replaced = line.substituteCode?.trim();
    if (!replaced) block('substitute', 'Missing the code this line replaces', 'purchasePrep.issue.substituteMissing');
    if (line.substituteType === 'CUSTOM' && !line.substituteReason?.trim()) block('substitute', 'Give the reason for buying another code', 'purchasePrep.issue.substituteReason');
    if (replaced && replaced === item.item_code) block('substitute', 'The new code is the same as the code it replaces', 'purchasePrep.issue.substituteSame');
  }

  // Duplicates and stock
  const scope: PurchaseScope = { itemCode: item.item_code, team: line.team, processStep: line.processStep };
  const sameTeamReq = ctx.openRequisitions.find((r) => sameScope(r, scope));
  if (sameTeamReq) warn(undefined, [`Same team already has open ${sameTeamReq.code}`, 'purchasePrep.issue.openSameTeam', { code: sameTeamReq.code }]);
  const twin = ctx.cartLines?.find((l) => l.id !== line.id && sameScope({ itemCode: l.itemCode, team: l.team, processStep: l.processStep }, scope));
  if (twin) warn(undefined, ['Another line in prep has the same code, team and process', 'purchasePrep.issue.twin']);
  if (needsQuote(item)) {
    // A code with no EMS price status has no name to show: no empty brackets.
    const status = upStatusLabel(item.unit_price_status_code);
    warn('item', [
      `No price${status ? ` (${status})` : ''}: LEC requests a quotation before the monthly appraisal`,
      status ? 'purchasePrep.issue.noPriceStatus' : 'purchasePrep.issue.noPrice',
      { status },
    ]);
    quoteSpecIssues(line, block);
  }
  if (item.transfer_qty > 0) warn('item', [`WH2 has ${item.transfer_qty} ${item.uom} to transfer`, 'purchasePrep.issue.wh2', { qty: item.transfer_qty, uom: item.uom }]);

  return { level: levelOf(issues), issues };
}

/**
 * Apply bulk values to the selected lines (by line id). Only fields present in `fields`
 * (and not empty strings) are written; everything else keeps its value.
 * Choosing a demand reason also sets its default priority unless a priority
 * is part of the same bulk edit.
 */
export function applyBulkFields(
  lines: readonly PurchasePrepItem[],
  selected: ReadonlySet<string>,
  fields: PrepLineFields,
  demandReasons: readonly DemandReasonConfig[],
): PurchasePrepItem[] {
  const patch: PrepLineFields = {};
  (Object.keys(fields) as (keyof PrepLineFields)[]).forEach((k) => {
    const v = fields[k];
    const empty = v === undefined || v === '' || (Array.isArray(v) && v.length === 0);
    if (!empty) (patch as Record<string, unknown>)[k] = v;
  });
  // A purchase reason sets the priority; a demand type only when no reason comes with it.
  if (!patch.priority) {
    const reason = purchaseReasonOf(patch.purchaseReason) ?? demandReasons.find((r) => r.code === patch.demandType);
    if (reason) patch.priority = reason.priority;
  }
  return lines.map((l) => (selected.has(l.id) ? { ...l, ...patch } : l));
}

/** Rough cost of the lines with known items. */
export function estimateTotal(
  lines: readonly PurchasePrepItem[],
  lookup: (code: string) => NexacroItemInfo | null,
): number {
  return lines.reduce((sum, l) => sum + (lookup(l.itemCode)?.unit_price_sp ?? 0) * l.quantity, 0);
}
