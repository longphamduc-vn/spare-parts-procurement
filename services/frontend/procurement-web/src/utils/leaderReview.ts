import type { NexacroItemInfo } from '../data/nexacroItems';
import type { RequisitionItem, RequisitionStatus, ReviewField, StageOutcome } from '../types/requisition';
import { applyReview, stageOf, type Actor, type ReviewEnv } from './review';
import { NO_GROUP } from './reasonGroups';
import { translator, type Translate } from '../i18n/translate';

/** The leader review groups by LEC's reason group (NO_GROUP when LEC has not set one). */
export const reasonGroupOf = (r: RequisitionItem) => r.reasonGroup || NO_GROUP;

/**
 * Leader review session.
 *
 * The leader reviews the requisitions offline, in one meeting, with the LEC
 * presenting them (in the EMS export a session shows up as a code such as
 * "2610B05" on 20-40 lines confirmed together). This module builds the meeting
 * agenda from every requisition waiting at the leader step, writes the
 * briefing LEC presents for each item from what the requestor entered, and
 * records all decisions of the meeting at once: every item is approved unless
 * an exception is entered.
 *
 * Over purchases are marked by the LEC reviewer during the LEC review, with a
 * common reason (as in the EMS over purchase reason column: MP, Setup, ...),
 * so the agenda is prepared before the meeting; it never guesses them from stock.
 */

/** Common over purchase reasons offered to LEC; reasons already used are added to these. */
export const COMMON_OVER_REASONS = ['MP', 'Setup', 'MC', 'Replace broken', 'Safety stock', 'MOQ', 'Long lead time'];

/** Reason choices: the defaults plus every common reason LEC has used before. */
export function overReasonOptions(reqs: readonly RequisitionItem[]): string[] {
  const used = reqs.map((r) => (r.overPurchase ? r.overPurchaseReason?.trim() : undefined)).filter((v): v is string => Boolean(v));
  return [...new Set([...COMMON_OVER_REASONS, ...used])];
}

export type AgendaFlag = 'OVER_PURCHASE' | 'NO_LOGIC' | 'HIGH_AMOUNT' | 'STOCK_COVERS' | 'ON_ORDER' | 'SEVERAL_REQUESTS';

export const FLAG_TEXT: Record<AgendaFlag, string> = {
  OVER_PURCHASE: 'Over purchase',
  NO_LOGIC: 'No quantity logic',
  HIGH_AMOUNT: 'High amount',
  STOCK_COVERS: 'Stock / WH2 could cover it',
  ON_ORDER: 'Already on order',
  SEVERAL_REQUESTS: 'Requested by several engineers',
};

export type ItemLookup = (code: string) => NexacroItemInfo | null;

/** Statuses of other requisitions that will still bring the part in (not received yet). */
const INCOMING: readonly RequisitionStatus[] = ['SUBMITTED', 'PENDING', 'UNDER_REVIEW', 'FEEDBACK_PENDING', 'APPROVED', 'ORDERED'];

/** What is already in stock or on the way for an item, so the leader can judge the quantity asked. */
export interface StockPicture {
  uom: string;
  onhand: number;
  allocated: number;
  available: number;
  /** Transferable from WH2. */
  wh2: number;
  waitRepair: number;
  /** On a PO, not received yet. */
  onOrder: number;
  /** On a PO waiting for approval / sending. */
  poStandby: number;
  /** Requested in EMS, not on a PO yet. */
  requestedInEms: number;
  /** Other open requisitions for the code (not in this agenda item). */
  otherOpen: { code: string; quantity: number; status: RequisitionStatus; requestor: string }[];
  otherOpenQty: number;
  /** Quantity asked in this agenda item. */
  asked: number;
  /** Available + WH2 reaches the quantity asked. */
  covers: boolean;
}

/** Stock, incoming quantities and other open requests of the agenda item (null when the code is unknown). */
export function stockPicture(
  g: Pick<AgendaGroup, 'itemCode' | 'requisitions' | 'quantity'>,
  lookup: ItemLookup,
  all: readonly RequisitionItem[] = [],
): StockPicture | null {
  const item = g.itemCode ? lookup(g.itemCode) : null;
  if (!item) return null;
  const inGroup = new Set(g.requisitions.map((r) => r.id));
  const otherOpen = all
    .filter((r) => !inGroup.has(r.id) && r.itemCode?.toUpperCase() === item.item_code.toUpperCase() && INCOMING.includes(r.status))
    .map((r) => ({ code: r.code, quantity: qtyOf(r), status: r.status, requestor: requestorOf(r) }));
  const available = Math.max(0, item.available_qty);
  const wh2 = Math.max(0, item.transfer_qty);
  return {
    uom: item.uom,
    onhand: item.onhand_qty,
    allocated: item.allocated_qty,
    available,
    wh2,
    waitRepair: Math.max(0, item.wait_repair_qty),
    onOrder: item.po_remained_qty ?? 0,
    poStandby: item.po_standby_qty ?? 0,
    requestedInEms: item.request_qty ?? 0,
    otherOpen,
    otherOpenQty: otherOpen.reduce((n, o) => n + o.quantity, 0),
    asked: g.quantity,
    covers: g.quantity > 0 && available + wh2 >= g.quantity,
  };
}

/** One line of the stock picture, for the briefing. */
export function stockText(s: StockPicture): string {
  const parts = [
    `On hand ${s.onhand} ${s.uom} (available ${s.available}, allocated ${s.allocated})`,
    s.wh2 > 0 ? `WH2 ${s.wh2}` : '',
    s.waitRepair > 0 ? `wait repair ${s.waitRepair}` : '',
    s.onOrder > 0 ? `on order ${s.onOrder}` : '',
    s.poStandby > 0 ? `PO waiting ${s.poStandby}` : '',
    s.requestedInEms > 0 ? `requested in EMS ${s.requestedInEms}` : '',
    s.otherOpen.length > 0 ? `other open requests ${s.otherOpenQty} (${s.otherOpen.map((o) => o.code).join(', ')})` : '',
  ];
  return parts.filter(Boolean).join(' · ');
}

/** Amount from which an item is flagged for the leader (USD). */
export const HIGH_AMOUNT_USD = 1000;

export interface AgendaGroup {
  /** Q-Code, or the requisition code when there is none. */
  key: string;
  itemCode?: string;
  title: string;
  requisitions: RequisitionItem[];
  quantity: number;
  unit: string;
  amount: number;
  flags: AgendaFlag[];
}

export interface AgendaSummary {
  items: number;
  requisitions: number;
  amount: number;
  /** Requisitions the requestor marked as over purchase. */
  overPurchase: number;
  /** Items with something to discuss (any flag but several requests). */
  flagged: number;
  /** By LEC's reason group. */
  byGroup: { group: string; count: number; amount: number }[];
}

/** Requisitions LEC can take to the leader now. */
export function leaderQueue(reqs: readonly RequisitionItem[]): RequisitionItem[] {
  return reqs.filter((r) => r.status === 'UNDER_REVIEW' && stageOf(r) === 'LEADER');
}

const qtyOf = (r: RequisitionItem) => r.approvedQuantity ?? r.quantity;
const amountOf = (r: RequisitionItem) => qtyOf(r) * (r.estimatedPrice || 0);
export const linesText = (r: RequisitionItem) => (r.machineLines?.length ? r.machineLines.join(', ') : r.machineLine ?? '');
const requestorOf = (r: RequisitionItem) => r.requestorName || r.requestedBy;

/**
 * The agenda: one entry per item, so the leader sees all requests for a part together.
 * With a catalog lookup, items that stock / WH2 could cover or that are already on order are flagged.
 */
export function buildAgenda(reqs: readonly RequisitionItem[], highAmount = HIGH_AMOUNT_USD, lookup?: ItemLookup): AgendaGroup[] {
  const groups = new Map<string, AgendaGroup>();
  for (const r of reqs) {
    const key = r.itemCode?.trim().toUpperCase() || r.code;
    let g = groups.get(key);
    if (!g) {
      g = { key, itemCode: r.itemCode, title: r.customName || r.title, requisitions: [], quantity: 0, unit: r.unit, amount: 0, flags: [] };
      groups.set(key, g);
    }
    g.requisitions.push(r);
    g.quantity += qtyOf(r);
    g.amount += amountOf(r);
  }
  for (const g of groups.values()) {
    const flags: AgendaFlag[] = [];
    if (g.requisitions.some((r) => r.overPurchase)) flags.push('OVER_PURCHASE');
    if (g.requisitions.some((r) => !r.quantityLogicText?.trim())) flags.push('NO_LOGIC');
    if (g.amount >= highAmount) flags.push('HIGH_AMOUNT');
    const item = lookup && g.itemCode ? lookup(g.itemCode) : null;
    if (item && g.quantity > 0 && Math.max(0, item.available_qty) + Math.max(0, item.transfer_qty) >= g.quantity) flags.push('STOCK_COVERS');
    if (item && (item.po_remained_qty ?? 0) > 0) flags.push('ON_ORDER');
    if (new Set(g.requisitions.map(requestorOf)).size > 1) flags.push('SEVERAL_REQUESTS');
    g.flags = flags;
  }
  // Items that need a discussion first, then by amount.
  return [...groups.values()].sort((a, b) => b.flags.length - a.flags.length || b.amount - a.amount);
}

export function summarize(agenda: readonly AgendaGroup[]): AgendaSummary {
  const byGroup = new Map<string, { count: number; amount: number }>();
  let overPurchase = 0;
  for (const g of agenda) {
    for (const r of g.requisitions) {
      const d = reasonGroupOf(r);
      const cur = byGroup.get(d) ?? { count: 0, amount: 0 };
      byGroup.set(d, { count: cur.count + 1, amount: cur.amount + amountOf(r) });
      if (r.overPurchase) overPurchase += 1;
    }
  }
  return {
    items: agenda.length,
    requisitions: agenda.reduce((n, g) => n + g.requisitions.length, 0),
    amount: agenda.reduce((n, g) => n + g.amount, 0),
    overPurchase,
    flagged: agenda.filter((g) => g.flags.some((f) => f !== 'SEVERAL_REQUESTS')).length,
    byGroup: [...byGroup.entries()].map(([group, v]) => ({ group, ...v })).sort((a, b) => b.amount - a.amount),
  };
}

const EN = translator('en');
const join = (parts: (string | undefined | false)[], sep = ', ') => parts.filter(Boolean).join(sep);

/**
 * Everything the requestor entered, as labelled values (briefing and export use the same list).
 * The briefing goes into the EMS review comment, so it keeps the English default; screens pass `t`.
 */
export function requestDetails(r: RequisitionItem, demandLabel?: (code: string) => string, t: Translate = EN): { label: string; value: string }[] {
  const reason = r.demandType ? (demandLabel?.(r.demandType) ?? r.demandType) : '';
  const packs = join([r.moq ? `MOQ ${r.moq}` : '', r.spq ? `SPQ ${r.spq}` : '', r.mpq ? `MPQ ${r.mpq}` : '']);
  const replaces = r.substituteCode ? t('leaderSession.detail.replaces', { code: r.substituteType ? `${r.substituteCode} (${r.substituteType})` : r.substituteCode }) : '';
  const sub = r.substituteCode ? join([replaces, r.substituteReason], ' – ') : '';
  const label = (k: string) => t(`leaderSession.detail.${k}`);
  return [
    { label: label('name'), value: r.customName || r.title },
    { label: label('requestor'), value: join([requestorOf(r), r.department]) },
    { label: label('reason'), value: join([reason, r.priority]) },
    { label: label('line'), value: join([linesText(r) && `${linesText(r)}`, r.processStep && t('leaderSession.detail.process', { process: r.processStep }), r.ebomEmNo && `EM No: ${r.ebomEmNo}`, r.machineName]) },
    { label: label('problem'), value: r.problemDescription ?? '' },
    {
      label: label('situation'),
      value: join(
        [
          r.currentSituation,
          r.lineRunningStatus && t(`leaderSession.detail.running.${r.lineRunningStatus}`),
          r.bufferQuantityOnLine !== undefined && t('leaderSession.detail.buffer', { qty: r.bufferQuantityOnLine, unit: r.unit }),
        ],
        ' · ',
      ),
    },
    { label: label('logic'), value: join([r.quantityLogicText?.trim(), `${r.quantity} ${r.unit}`, packs], ' → ') },
    {
      label: label('usage'),
      value: join([r.usageStart && r.usageEnd ? `${r.usageStart} – ${r.usageEnd}` : r.usageStart, r.targetDeliveryDate && t('leaderSession.detail.neededBy', { date: r.targetDeliveryDate })], ' · '),
    },
    { label: label('over'), value: r.overPurchase ? t('leaderSession.detail.overYes', { reason: r.overPurchaseReason ?? '' }) : t('leaderSession.detail.overNo') },
    ...(sub ? [{ label: label('codeChange'), value: sub }] : []),
    ...(r.customName && r.customNameReason ? [{ label: label('nameReason'), value: r.customNameReason }] : []),
  ];
}

/** The briefing LEC presents for one requisition (the points of the review comment kept in EMS). */
export function briefing(r: RequisitionItem, demandLabel?: (code: string) => string): string {
  return requestDetails(r, demandLabel)
    .map((d) => `${d.label}: ${d.value}`)
    .join('\n');
}

/** Briefing of every requisition for the item, separated like the EMS comments; the stock line first when known. */
export function groupBriefing(g: AgendaGroup, demandLabel?: (code: string) => string, stock?: StockPicture | null): string {
  const body = g.requisitions.map((r) => briefing(r, demandLabel)).join('\n---\n');
  return stock ? `Stock: ${stockText(stock)}\n${body}` : body;
}

/** Default session code: year, month and day of the meeting, e.g. "LR-261124". */
export function defaultSessionCode(date: string): string {
  return `LR-${date.slice(2, 4)}${date.slice(5, 7)}${date.slice(8, 10)}`;
}

/** An exception to "approve all" entered for one requisition. */
export interface SessionDecision {
  outcome: StageOutcome;
  note?: string;
  /** APPROVE: quantity the leader approved (defaults to the current one). */
  approvedQty?: number;
  /** CHANGES: fields the requestor must correct. */
  fields?: ReviewField[];
}

export interface LeaderSession {
  code: string;
  /** YYYY-MM-DD of the meeting. */
  date: string;
  leader: string;
  /** Requisition id -> decision; requisitions without one are approved as they are. */
  decisions: Readonly<Record<string, SessionDecision>>;
}

export type SessionResult =
  | { ok: true; reqs: RequisitionItem[]; counts: Record<StageOutcome, number> }
  | { ok: false; errors: string[] };

/**
 * Record the meeting: apply the leader decision to every requisition in it.
 * All or nothing, so a half-recorded meeting never exists; the errors name the
 * requisitions to fix.
 */
export function applyLeaderSession(
  reqs: readonly RequisitionItem[],
  ids: readonly string[],
  session: LeaderSession,
  actor: Actor,
  env: ReviewEnv,
): SessionResult {
  const errors: string[] = [];
  const leader = session.leader.trim();
  const code = session.code.trim();
  if (!leader) errors.push('Enter the leader who held the review');
  if (!code) errors.push('Enter the session code');
  if (!ids.length) errors.push('No requisitions in the session');
  if (errors.length) return { ok: false, errors };

  const counts: Record<StageOutcome, number> = { APPROVE: 0, CHANGES: 0, REJECT: 0 };
  const updated = new Map<string, RequisitionItem>();
  for (const id of ids) {
    const req = reqs.find((r) => r.id === id);
    if (!req) {
      errors.push((env.t ?? translator('en'))('reviewRules.notFoundId', { id }));
      continue;
    }
    const d = session.decisions[id] ?? { outcome: 'APPROVE' as const };
    const note = d.note?.trim();
    const result = applyReview(
      req,
      'LEADER_DECISION',
      { outcome: d.outcome, note: note ? `[${code}] ${note}` : undefined, onBehalfOf: leader, approvedQty: d.approvedQty, fields: d.fields },
      actor,
      env,
    );
    if (!result.ok) {
      errors.push(`${req.code}: ${result.error}`);
      continue;
    }
    const next = result.req;
    if (next.leaderDecision) next.leaderDecision = { ...next.leaderDecision, sessionCode: code, sessionDate: session.date, note: note || undefined };
    // An approval without a note still shows which meeting decided it.
    const last = next.reviewHistory?.[next.reviewHistory.length - 1];
    if (last && !note) last.note = `${last.note} [${code}]`;
    updated.set(id, next);
    counts[d.outcome] += 1;
  }
  if (errors.length) return { ok: false, errors };
  return { ok: true, reqs: reqs.map((r) => updated.get(r.id) ?? r), counts };
}

/** Rows for the agenda/minutes file (opens in Excel): every field the requestor entered, then the decision. */
export function agendaRows(
  agenda: readonly AgendaGroup[],
  session: Pick<LeaderSession, 'code' | 'date' | 'leader' | 'decisions'>,
  demandLabel?: (code: string) => string,
  stockOf?: (g: AgendaGroup) => StockPicture | null,
): (string | number)[][] {
  const header = [
    'Session', 'Date', 'Leader', 'Item', 'Name', 'Requisition', 'Requestor', 'Team', 'Reason group (LEC)', 'Demand', 'Priority',
    'Process', 'Lines', 'EM No', 'Machine', 'Problem', 'Line situation', 'Line status', 'Buffer on line',
    'Quantity logic', 'Qty', 'Unit', 'Unit price', 'Amount', 'Usage start', 'Usage end', 'Needed by',
    'Over purchase', 'Over purchase reason', 'Replaces code', 'Code change reason',
    'On hand', 'Available', 'WH2', 'On order', 'Other open requests', 'Flags', 'Decision', 'Approved qty', 'Leader feedback',
  ];
  const rows: (string | number)[][] = [header];
  for (const g of agenda) {
    const s = stockOf?.(g) ?? null;
    for (const r of g.requisitions) {
      const d = session.decisions[r.id] ?? { outcome: 'APPROVE' as const };
      rows.push([
        session.code, session.date, session.leader, g.itemCode ?? '', r.customName || r.title, r.code, requestorOf(r), r.department, r.reasonGroup ?? '',
        r.demandType ? (demandLabel?.(r.demandType) ?? r.demandType) : '', r.priority,
        r.processStep ?? '', linesText(r), r.ebomEmNo ?? '', r.machineName ?? '', r.problemDescription ?? '', r.currentSituation ?? '',
        r.lineRunningStatus ?? '', r.bufferQuantityOnLine ?? '',
        r.quantityLogicText ?? '', qtyOf(r), r.unit, r.estimatedPrice, Number(amountOf(r).toFixed(2)), r.usageStart ?? '', r.usageEnd ?? '',
        r.targetDeliveryDate ?? '', r.overPurchase ? 'Y' : 'N', r.overPurchase ? r.overPurchaseReason ?? '' : '',
        r.substituteCode ? `${r.substituteCode}${r.substituteType ? ` (${r.substituteType})` : ''}` : '', r.substituteReason ?? '',
        s?.onhand ?? '', s?.available ?? '', s?.wh2 ?? '', s?.onOrder ?? '', s ? s.otherOpenQty : '',
        g.flags.map((f) => FLAG_TEXT[f]).join('; '), d.outcome, d.outcome === 'APPROVE' ? d.approvedQty ?? qtyOf(r) : '', d.note ?? '',
      ]);
    }
  }
  return rows;
}

/** How the leader session lists the items. */
export type AgendaGrouping = 'ITEM' | 'PROCESS' | 'REASON';

export interface AgendaSection {
  /** Process or demand reason code; "" for the single ITEM section. */
  key: string;
  requisitions: RequisitionItem[];
  amount: number;
  /** Over purchase reasons in the section with their counts (reason classification). */
  overReasons: { reason: string; count: number }[];
  agenda: AgendaGroup[];
}

const sectionKey = (r: RequisitionItem, by: AgendaGrouping) =>
  by === 'PROCESS' ? r.processStep?.trim() || '—' : by === 'REASON' ? reasonGroupOf(r) : '';

/**
 * The agenda in sections: one per process or per demand reason (largest amount first), or a
 * single section by item. Inside a section the items are grouped as in buildAgenda, so an item
 * asked by two processes shows under both, with the requests of each.
 */
export function agendaSections(
  reqs: readonly RequisitionItem[],
  by: AgendaGrouping,
  lookup?: ItemLookup,
  highAmount = HIGH_AMOUNT_USD,
): AgendaSection[] {
  const buckets = new Map<string, RequisitionItem[]>();
  for (const r of reqs) {
    const k = sectionKey(r, by);
    buckets.set(k, [...(buckets.get(k) ?? []), r]);
  }
  return [...buckets.entries()]
    .map(([key, list]) => {
      const over = new Map<string, number>();
      for (const r of list) {
        if (!r.overPurchase) continue;
        const reason = r.overPurchaseReason?.trim() || 'Other';
        over.set(reason, (over.get(reason) ?? 0) + 1);
      }
      return {
        key,
        requisitions: list,
        amount: list.reduce((n, r) => n + amountOf(r), 0),
        overReasons: [...over.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
        agenda: buildAgenda(list, highAmount, lookup),
      };
    })
    .sort((a, b) => b.amount - a.amount || a.key.localeCompare(b.key));
}
