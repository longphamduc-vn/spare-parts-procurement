/**
 * Replenishment domain.
 *
 * Three layers of data, kept apart on purpose:
 * - Code profile (entered once): custom name, substitute group, replenishment rule.
 * - Purchase prep (per purchase): the cart of lines staged before submission.
 * - Requisitions (tracking): created from the cart, see requisition.ts.
 */
import type { DemandType, Priority, QuotePurpose, QuoteSpec, RequisitionPurpose } from './requisition';
import type { ProcessType } from './equipment';

/**
 * How a minimum-stock rule shares the code's stock (stock is not split by team).
 * OWN:    this team's own minimum, compared with total stock + every team's open orders.
 * SHARED: one minimum for the whole code; at most one SHARED rule per code.
 * POOLED: the threshold is the sum of all POOLED minimums for the code; the
 *         shortfall is split between those teams in proportion to their minimum.
 */
export type MinStockMode = 'OWN' | 'SHARED' | 'POOLED';

/**
 * A rule registered for one Q-Code by one team (optionally for one process).
 * A code can have several rules: different teams and processes buy it.
 * Either trigger (or both) may be enabled; it fires as soon as any does.
 */
export interface ReplenishmentRule {
  id: string;
  itemCode: string;
  /** Team id (TeamType) the purchase is for. */
  team: string;
  /** Process the purchase is for; undefined = any process of the team. */
  processStep?: ProcessType;
  /** Recurring purchase: re-order every `intervalDays` days. */
  periodic?: {
    intervalDays: number;
    /** ISO date of the last order; the next one is due `intervalDays` later. */
    lastOrderedAt: string;
    /** Start suggesting this many days before the due date. */
    remindDays: number;
  };
  /** Minimum stock: suggest when available quantity drops below this level. */
  minStock?: number;
  /** How the minimum relates to other teams' rules on the same code (default OWN). */
  minStockMode?: MinStockMode;
  /** Refill up to this level when the minimum is breached (defaults to minStock). */
  targetStock?: number;
  /** Default quantity to order when the rule fires. */
  orderQty: number;
  demandType?: DemandType;
  /** Production model (from line models or entered on the rule). */
  modelProduction?: string;
  /** Equipment hierarchy (from the EM No master or entered on the rule). */
  machineName?: string;
  ebomUnit?: string;
  ebomAssembly?: string;
  ownerId: string;
  ownerName: string;
  note?: string;
  paused?: boolean;
  createdAt: string;
  updatedAt: string;
  createdBy?: string;
  createdByName?: string;
  updatedBy?: string;
  updatedByName?: string;
}

/** 'TWO_WAY': all members interchangeable. 'ONE_WAY': members replace the primary only. */
export type SubstituteDirection = 'TWO_WAY' | 'ONE_WAY';

/** Q-Codes that can be used in place of one another. A code belongs to at most one group. */
export interface SubstituteGroup {
  id: string;
  name: string;
  direction: SubstituteDirection;
  /** Preferred code to buy; always one of `codes`. */
  primaryCode: string;
  codes: string[];
  note?: string;
  createdBy: string;
  updatedAt: string;
}

export type ReplenishmentTrigger = 'PERIODIC' | 'MIN_STOCK';

export type PrepSource = 'MANUAL' | ReplenishmentTrigger;

export type LineRunningStatus = 'NORMAL' | 'DEGRADED' | 'STALLED';
/**
 * Why another code is bought instead of the one first chosen: EMS CI (improved) code,
 * EOL replacement, duplicate code, a member of a substitute group, or a code the user typed.
 */
export type SubstituteType = 'CI' | 'EOL' | 'DUP' | 'GROUP' | 'CUSTOM';

/**
 * Per-purchase fields: everything a requisition needs. The bulk-apply bar can
 * write any of them to several lines at once.
 */
export interface PrepLineFields {
  /** Buy it, or only ask for a price (missing: buy). Each purpose has its own fields and checks. */
  purpose?: RequisitionPurpose;
  /** Quote only: why the price is asked for and the day it is needed by. */
  quotePurpose?: QuotePurpose;
  quoteDueDate?: string;
  quoteSpec?: QuoteSpec;
  // Reason
  demandType?: DemandType;
  priority?: Priority;
  /** Requestor's urgent flag: urgent requisitions skip the price wait; they still go to the monthly appraisal. */
  urgent?: boolean;
  urgentReason?: string;
  neededBy?: string;
  // Where it is used
  processStep?: ProcessType;
  machineLines?: string[];
  /** @deprecated single line from older carts; read as machineLines. */
  machineLine?: string;
  machineName?: string;
  ebomUnit?: string;
  ebomAssembly?: string;
  /** The EM No of the machine, unit and assembly picked (the first match on the lines). */
  emNo?: string;
  // Why: purchase reason and justification (utils/purchaseReasons.ts)
  purchaseReason?: string;
  /** Why the part is bought new: WHY_NEW_OPTIONS codes. */
  whyNew?: string[];
  whyNewNote?: string;
  /** Ticket, PM plan, 8D, project or notice the purchase rests on. */
  referenceNo?: string;
  problemDescription?: string;
  currentSituation?: string;
  lineRunningStatus?: LineRunningStatus;
  bufferQuantityOnLine?: number;
  /** Engineer's usage plan, YYYY-MM-DD. Required before submission. */
  usageStart?: string;
  usageEnd?: string;
  // How much
  quantityFormula?: string;
  spq?: number;
  /** The quote-only requisition (its code) this purchase is made from, and the unit price it was quoted. */
  fromQuoteRequisitionId?: string;
  quotedUnitPrice?: number;
  // Substitute and naming
  substituteType?: SubstituteType;
  substituteCode?: string;
  substituteReason?: string;
  customNameReason?: string;
}

export type PrepLineField = keyof PrepLineFields;

/**
 * One purchase staged before submission. The same code may appear on several
 * lines (different team, process, EM No or usage plan).
 */
export interface PurchasePrepItem extends PrepLineFields {
  id: string;
  itemCode: string;
  /** Team id the purchase is for. */
  team: string;
  /** Rule that produced the line, if any. */
  ruleId?: string;
  quantity: number;
  source: PrepSource;
  /** Code whose rule produced this line, when a substitute is bought instead. */
  ruleCode?: string;
  addedBy: string;
  addedAt: string;
}

export type SuggestionUrgency = 'OVERDUE' | 'OUT_OF_STOCK' | 'BELOW_MIN' | 'UPCOMING';

/** Why a rule's code is (or is about to be) suggested for purchase. */
export interface ReplenishmentSuggestion {
  ruleId: string;
  team: string;
  processStep?: ProcessType;
  minStockMode?: MinStockMode;
  /** Other teams with a rule for the same code. */
  otherTeams: string[];
  /** Code the rule is registered on. */
  itemCode: string;
  /** Code proposed for purchase; differs from itemCode when a substitute is preferred. */
  purchaseCode: string;
  triggers: ReplenishmentTrigger[];
  urgency: SuggestionUrgency;
  /** PERIODIC only: whole days until the next order (negative = overdue). */
  daysUntilDue?: number;
  nextDueAt?: string;
  /** Stock compared against the minimum (group total when the code is in a group). */
  availableQty: number;
  /** Quantity already on open requisitions, subtracted before suggesting more. */
  openQty: number;
  shortfall?: number;
  suggestedQty: number;
  estimatedCost: number;
  /** Stop PO or Disuse on the purchase code: a new PO will be blocked. */
  blocked: boolean;
  /** Transferable WH2 stock across the group; a transfer may replace the purchase. */
  transferQty: number;
  groupId?: string;
  inPrepList: boolean;
  hasOpenRequisition: boolean;
}
