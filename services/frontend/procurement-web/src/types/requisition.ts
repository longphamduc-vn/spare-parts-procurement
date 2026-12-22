export type RequisitionStatus = 
  | 'DRAFT'
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'FEEDBACK_PENDING'
  | 'PENDING'
  | 'APPROVED'
  | 'REJECTED'
  | 'ORDERED'
  | 'FULFILLED'
  /** Cancelled by the requestor before a decision. */
  | 'WITHDRAWN'
  /** End of a quote-only requisition: the price is known; it is never ordered. */
  | 'QUOTED';

/** Purchase (default) or only a price for now (docs/plans/quote-only-requisition-plan.md). */
export type RequisitionPurpose = 'PURCHASE' | 'QUOTE_ONLY';
/** Why a price is asked for (quote-only requisitions). */
export type QuotePurpose = 'BUDGET' | 'NEW_MODEL' | 'COMPARE' | 'PRICE_UPDATE' | 'OTHER';

/** What the purchaser needs to quote a part: the columns of the quote mail the requestor fills. */
export interface QuoteSpec {
  chemical?: 'Y' | 'N';
  /** A standard item, or a special spec ordered from the equipment maker. */
  specOrder?: 'STANDARD' | 'SPECIAL';
  /** Vietnamese name, use, material and specifications, one per line. */
  viDescription?: string;
  /** Set by the assistant: FOUND rests on the sources in viLinks, DRAFT is to be checked. */
  viSource?: 'FOUND' | 'DRAFT';
  viLinks?: string[];
  /** Typed over the EM No's maker and location; empty: the EM No's values. */
  equipmentMaker?: string;
  location?: string;
  drawingSubmitter?: string;
}

export type Priority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';


export type DemandType = 'BM' | 'MP' | 'Setup' | 'MC' | 'Setup/MC' | 'PD' | string;

export interface DemandReasonConfig {
  code: DemandType | string;
  label: string;
  priority: Priority;
  impactDescription: string;
  badgeColor?: string;
}

export interface RequisitionFeedback {
  id: string;
  author: string;
  employeeId?: string;
  role: 'REQUESTOR' | 'REVIEWER' | 'ADMIN';
  message: string;
  timestamp: string;
  actionTaken?: 'REQUEST_INFO' | 'PROVIDE_INFO' | 'APPROVE' | 'REJECT';
}

/** Step of the review between requestor and LEC (see utils/review.ts). */
export type ReviewAction =
  | 'START_REVIEW'
  | 'REQUEST_INFO'
  | 'RESUBMIT'
  /** LEC: pass the LEC review (to the leader), or the final confirmation (APPROVED). */
  | 'APPROVE'
  /** LEC records the leader's decision from the offline review. */
  | 'LEADER_DECISION'
  /** Requestor accepts the result of the leader review. */
  | 'CONFIRM'
  /** Requestor does not accept it: back to the leader review. */
  | 'DISPUTE'
  /** LEC records the cost team's decision. */
  | 'COST_DECISION'
  | 'REJECT'
  | 'WITHDRAW'
  | 'REASSIGN'
  | 'COMMENT'
  /** Requestor changes the usage dates (reason required). */
  | 'UPDATE_USAGE'
  /** LEC marks (or clears) the over purchase flag with its common reason, before the leader review. */
  | 'MARK_OVER'
  /** LEC classifies the demand reason again (changes.demandType), before the leader review. */
  | 'RECLASSIFY'
  /** LEC asks Master Code to activate a Stop PO code again, or records the answer. */
  | 'ACTIVE_CODE'
  /** LEC asks a purchaser for a price, or records the quoted price. */
  | 'QUOTE'
  /** Requestor or LEC buys another code (a substitute) instead; possible until the PO request. */
  | 'CHANGE_CODE'
  /** LEC closes an approved quote-only requisition with its price (QUOTED). */
  | 'CLOSE_QUOTED'
  /** A purchase requisition was made from a quote-only one (note: the other code). */
  | 'LINK_PURCHASE';

/**
 * Review steps every requisition goes through:
 * LEC review -> leader review (offline, entered by LEC) -> requestor confirmation
 * -> cost team review (through LEC) -> LEC confirmation -> DONE (approved).
 */
export type ReviewStage = 'LEC' | 'LEADER' | 'REQUESTOR_CONFIRM' | 'COST' | 'LEC_CONFIRM' | 'DONE';

export type StageOutcome = 'APPROVE' | 'CHANGES' | 'REJECT';

/** Fields LEC can ask the requestor to correct. */
export type ReviewField =
  | 'quantity'
  | 'demandType'
  | 'processStep'
  | 'lines'
  | 'emNo'
  | 'problemDescription'
  | 'currentSituation'
  | 'usage'
  | 'substitute';

export interface ReviewEvent {
  id: string;
  action: ReviewAction;
  by: string;
  byEmployeeId: string;
  role: 'REQUESTOR' | 'REVIEWER' | 'ADMIN';
  at: string;
  note?: string;
  /** REQUEST_INFO: fields to correct. */
  fields?: ReviewField[];
  /** APPROVE: approved quantity. */
  quantity?: number;
  /** REASSIGN: new reviewer. */
  reviewer?: string;
  revision?: number;
  /** Review step the event happened in. */
  stage?: ReviewStage;
  /** LEADER_DECISION / COST_DECISION result. */
  outcome?: StageOutcome;
  /** Whose feedback LEC entered (leader name, cost team member). */
  onBehalfOf?: string;
}

export interface FieldChange {
  revision: number;
  field: string;
  from: string;
  to: string;
  by: string;
  at: string;
}

export interface ActiveCodeState {
  status: 'NEEDED' | 'REQUESTED' | 'ACTIVE' | 'REJECTED';
  contact?: string;
  requestedAt?: string;
  resolvedAt?: string;
  by?: string;
  note?: string;
}

/**
 * Price of a code without one, in four steps: a purchaser assigned to the code (asked from the
 * purchase team when there is none), the RFQ requested in EMS, a mail to the purchaser, then the
 * price registered in EMS (read back by Check EMS). status REQUESTED = the purchaser was mailed.
 */
export interface QuoteState {
  status: 'NEEDED' | 'REQUESTED' | 'RECEIVED';
  /** Purchaser assigned to the code. */
  purchaser?: string;
  /** Asked the purchase team to assign a purchaser: when and whom. */
  assignAskedAt?: string;
  assignAskedFrom?: string;
  /** RFQ requested in EMS. */
  emsRequestedAt?: string;
  /** Price status last read from EMS (UP001 registered … UP005 none) and when. */
  emsStatus?: string;
  checkedAt?: string;
  requestedAt?: string;
  receivedAt?: string;
  unitPrice?: number;
  by?: string;
  note?: string;
}

export interface RequisitionItem {
  id: string;
  code: string;
  itemCode?: string;
  title: string;
  category: string;
  quantity: number;
  unit: string;
  estimatedPrice: number;
  /** Unit price when registered; kept the first time the cost team or a code change replaces estimatedPrice. */
  registeredUnitPrice?: number;
  currency: string;
  status: RequisitionStatus;
  priority: Priority;
  department: string;
  requestedBy: string; // e.g. EMP-882104 (David Kim)
  requestorEmployeeId?: string;
  requestorName?: string;
  createdAt: string;
  targetDeliveryDate?: string;
  notes?: string;


  // Review between requestor and LEC
  /** 1 on submission, +1 on every resubmission. */
  revision?: number;
  reviewHistory?: ReviewEvent[];
  changeLog?: FieldChange[];
  /** Fields LEC asked to correct (empty = any field). */
  infoRequestedFields?: ReviewField[];
  /** Current review step (missing on older requisitions: derived from the status). */
  reviewStage?: ReviewStage;
  /** Last decision of the leader review, entered by LEC. */
  leaderDecision?: {
    outcome: StageOutcome;
    by: string;
    enteredBy: string;
    at: string;
    note?: string;
    quantity?: number;
    /** Leader review meeting it was decided in (see utils/leaderReview.ts). */
    sessionCode?: string;
    sessionDate?: string;
  };
  /** Last decision of the cost team, entered by LEC. */
  costDecision?: { outcome: StageOutcome; by: string; enteredBy: string; at: string; note?: string; unitPrice?: number };

  // Extended registration fields
  customName?: string;
  customNameReason?: string;
  substituteCode?: string;
  /** Why itemCode is bought instead of substituteCode (the code first chosen). */
  substituteType?: 'CI' | 'EOL' | 'DUP' | 'GROUP' | 'CUSTOM';
  substituteReason?: string;
  processStep?: string;       // PA, PB, PC, PD, PE, PF

  // Hierarchy: Machine => Unit => Assembly
  machineName?: string;       // Level 1: Machine (e.g. Die Bonder PE-01)
  machineLine?: string;       // e.g. Line #204, Line #601
  machineLines?: string[];    // Multi-selected Lines e.g. ['Line #201', 'Line #202', 'Line #204']
  ebomUnitCode?: string;      // Level 2: Unit (e.g. UNT-VAC-02 Vacuum Unit)
  ebomAssemblyCode?: string;  // Level 3: Assembly (e.g. ASM-PE-001 Bonding Head)
  ebomMechanism?: string;
  ebomEmNo?: string;          // 14 Chars (e.g. FABMTL21EC0101)
  ebomPartLevel?: string;
  ebomLifespan?: string;
  ebomDrawingNo?: string;
  ebomRegistered?: boolean;   // Registered / linked to EBOM Master

  // Packaging, Order Limits & Stock Thresholds
  moq?: number;               // Minimum Order Quantity
  mpq?: number;               // Master Package Quantity
  spq?: number;               // Standard Package Quantity
  safetyStock?: number;       // Safety stock threshold to trigger purchase warning
  purchaseCycle?: string;     // NONE, MONTHLY, QUARTERLY, BIWEEKLY, CUSTOM_DAYS

  demandType?: DemandType;
  urgencyLevel?: Priority;
  /** Flagged urgent by the requestor (with the reason): urgent requisitions skip the price wait. */
  urgent?: boolean;
  urgentReason?: string;
  /** The code was Stop PO when registered: Master Code must activate it before the monthly appraisal. */
  activeCode?: ActiveCodeState;
  /** The code had no price when registered: a purchaser quotes it before the monthly appraisal. */
  quote?: QuoteState;
  /** Purchase reason and justification (utils/purchaseReasons.ts), beside the demand type. */
  purchaseReason?: string;
  whyNew?: string[];
  whyNewNote?: string;
  referenceNo?: string;
  problemDescription?: string;
  currentSituation?: string;
  lineRunningStatus?: 'NORMAL' | 'DEGRADED' | 'STALLED';
  bufferQuantityOnLine?: number;
  quantityLogicText?: string;
  /**
   * Over purchase (beyond the stock target), marked by the LEC reviewer during
   * the LEC review to prepare the leader review, with a common reason (MP, Setup, ...).
   */
  overPurchase?: boolean;
  overPurchaseReason?: string;
  /** LEC's reason group for the monthly appraisal, from what the requestor wrote (utils/reasonGroups). */
  reasonGroup?: string;

  // Review & Decision Matrix Tracking fields
  feedbacks?: RequisitionFeedback[];
  reviewerName?: string;
  reviewerEmployeeId?: string;
  reviewedAt?: string;
  reviewDecisionNotes?: string;
  approvedQuantity?: number;
  procurementStrategy?: 'PURCHASE_NEW' | 'WH_TRANSFER' | 'WORKSHOP_REPAIR' | 'CI_SUBSTITUTE';
  costSavingUSD?: number;

  // LEC Batch Action & Progress Tracking fields
  monthlyAppraisal?: boolean;           // Flagged for monthly equipment committee appraisal
  monthlyAppraisalMonth?: string;       // e.g. "2026-11"
  assignedReviewer?: string;            // Assigned Reviewer / Quotation Specialist
  assignedReviewerEmployeeId?: string;  // Assigned Reviewer Employee ID
  systemRequested?: boolean;            // Transmitted to ERP/EMS backend
  systemRequestId?: string;             // e.g. "EMS-REQ-88410"
  systemRequestedAt?: string;
  emailNotified?: boolean;              // Email notification alert dispatched
  emailNotifiedAt?: string;

  /** Missing on older requisitions: a purchase. */
  purpose?: RequisitionPurpose;
  /** Quote only: why the price is asked for, and the day it is needed by (YYYY-MM-DD). */
  quotePurpose?: QuotePurpose;
  quoteDueDate?: string;
  quoteSpec?: QuoteSpec;
  /** Quote only, closed as quoted: when, and the unit price it ended with. */
  quotedAt?: string;
  quotedUnitPrice?: number;
  /** Quote only: the purchase requisition made from it (its code). */
  purchaseRequisitionId?: string;
  /** Purchase: the quote-only requisition it was made from. */
  fromQuoteRequisitionId?: string;

  /** Shared by requisitions submitted together from the purchase prep cart. */
  batchId?: string;
  /** Team id (TeamType) the purchase is for; `department` holds its label. */
  team?: string;
  /** Replenishment rule that produced this requisition. */
  ruleId?: string;

  // Usage plan: entered by the engineer, re-scheduled by LEC
  usageStart?: string;          // YYYY-MM-DD, engineer's plan
  usageEnd?: string;
  replannedUsageStart?: string; // YYYY-MM-DD, LEC re-schedule (engineer's plan is kept)
  replannedUsageEnd?: string;
  replanNote?: string;
  replannedBy?: string;
  replannedAt?: string;

  // Delivery dates entered by LEC
  etd?: string;                 // YYYY-MM-DD, estimated departure from vendor
  eta?: string;                 // YYYY-MM-DD, estimated arrival at site
  deliveryUpdatedBy?: string;
  deliveryUpdatedAt?: string;

  /** EMS purchase request number (PRV), once known: links the requisition to its PO line. */
  emsPrvNo?: string;
  /** WO number of the EMS PO line LEC linked (a confirmed suggestion); wins over emsPrvNo. */
  emsWoNo?: string;
}
