import { hasPrice } from './qcodeVerdict';
import { fillHtml, htmlToText, itemsTable, mailDocument, textToHtml } from './mailHtml';
/**
 * Who LEC asks before the monthly appraisal, and the mails it sends them:
 * - Master Code: activates a code again when it is Stop PO.
 * - Purchaser: quotes a price for a code without one.
 * Contacts and mail templates are kept in Settings > Purchase policy > Master Code & Purchaser.
 */

export type ContactRole = 'MASTER_CODE' | 'PURCHASER';

export interface SourcingContact {
  employeeId: string;
  name: string;
  email: string;
  /** Extra recipients, separated by ";". */
  cc?: string;
  /** Catalog groups this person handles (empty = every group). */
  scope: string[];
  active: boolean;
  /** EMS personId: the buyerId EMS shows on a code assigned to this purchaser (item-popup). */
  emsPersonId?: string;
}

export type SourcingContacts = Record<ContactRole, SourcingContact[]>;

/** ASSIGN: ask the purchase team to assign a purchaser to codes that have none. */
export type MailKind = 'ACTIVE_CODE' | 'QUOTE' | 'ASSIGN';

export interface MailTemplate {
  subject: string;
  body: string;
}

export const CONTACTS_KEY = 'ops_procurement_sourcing_contacts';
export const TEMPLATES_KEY = 'ops_procurement_mail_templates';

export const EMPTY_CONTACTS: SourcingContacts = { MASTER_CODE: [], PURCHASER: [] };

/** Contacts before anyone edits Settings; configure purchasers in Settings > Master Code & Purchaser. */
export const DEFAULT_CONTACTS: SourcingContacts = {
  MASTER_CODE: [],
  PURCHASER: [],
};

/** Placeholders a template may use, filled from the requisition. */
export const MAIL_VARS = [
  'code',
  'description',
  'maker',
  'model',
  'qty',
  'unit',
  'requestor',
  'team',
  'process',
  'reason',
  'needed_by',
  'usage_start',
  'lec',
  'req',
  'contact',
  'items',
  'count',
] as const;
export type MailVars = Partial<Record<(typeof MAIL_VARS)[number], string | number | undefined>>;

/** Bodies are HTML (rich text editor); the sender's signature is added after them. */
export const DEFAULT_TEMPLATES: Record<MailKind, MailTemplate> = {
  ACTIVE_CODE: {
    subject: '[Active Code] {count} code(s) - {team}',
    body: '<p>Dear <b>{contact},</b></p><p></p><p>Please activate again the codes below (Stop PO in EMS) so that they can be purchased.</p><p></p><p>{items}</p><p></p><p>Thanks and best regards,</p>',
  },
  QUOTE: {
    subject: '[Request price] {count} code(s) - {team}',
    body: '<p>Dear <b>{contact},</b></p><p></p><p>The RFQ for the codes below is requested in EMS. Please register their unit price in EMS.</p><p></p><p>{items}</p><p></p><p>Thanks and best regards,</p>',
  },
  ASSIGN: {
    subject: '[Assign purchaser] {count} code(s) - {team}',
    body: '<p>Dear <b>{contact},</b></p><p></p><p>The codes below have no price and no purchaser. Please assign a purchaser to them.</p><p></p><p>{items}</p><p></p><p>Thanks and best regards,</p>',
  },
};

/** Fills {name} placeholders; unknown or empty ones become "—". */
export function fillTemplate(text: string, vars: MailVars): string {
  return text.replace(/\{(\w+)\}/g, (all, name: string) => {
    if (!(MAIL_VARS as readonly string[]).includes(name)) return all;
    const v = vars[name as keyof MailVars];
    return v === undefined || v === '' ? '—' : String(v);
  });
}

/** Active contacts of a role for a catalog group: the ones handling the group first, then those handling every group. */
export function contactsFor(contacts: SourcingContacts, role: ContactRole, catalogGroup?: string): SourcingContact[] {
  const active = (contacts[role] ?? []).filter((c) => c.active);
  const group = (catalogGroup ?? '').toLowerCase();
  const handles = active.filter((c) => c.scope.some((s) => s.toLowerCase() === group));
  return [...handles, ...active.filter((c) => !c.scope.length && !handles.includes(c))];
}

/** What a mail needs from each requisition. */
export interface MailRequisition {
  code: string;
  itemCode?: string;
  title: string;
  quantity: number;
  approvedQuantity?: number;
  unit: string;
  requestorName?: string;
  department: string;
  processStep?: string;
  demandType?: string;
  targetDeliveryDate?: string;
  usageStart?: string;
}

const joinUnique = (values: (string | undefined)[]) => [...new Set(values.filter((v): v is string => Boolean(v)))].join(', ');
const earliest = (values: (string | undefined)[]) => values.filter((v): v is string => Boolean(v)).sort()[0];

/** One Q-code of a list mail, with its requisitions. */
export interface MailGroup {
  itemCode: string;
  title: string;
  unit: string;
  reqs: readonly MailRequisition[];
  item?: { maker?: string; model?: string; catalog_group?: string } | null;
  /** Stop PO reason (when requesting Active Code from Master Code). */
  stopReason?: string;
}

export const ITEM_COLUMNS = ['No', 'Code', 'Description', 'Maker / model', 'Quantity', 'Needed by', 'Requisitions'] as const;
export const ACTIVE_CODE_COLUMNS = ['No', 'Q-Code', 'Description', 'Maker / model', 'Stop reason', 'Quantity', 'Needed by', 'Requisitions'] as const;
export const STOP_PO_COLUMNS = ['No', 'Q-Code', 'Description', 'Stop reason'] as const;

/** One row of the list: no, code, description, maker / model, total quantity, need date, requisitions. */
export function itemRow(g: MailGroup, i: number): string[] {
  const qty = g.reqs.reduce((n, r) => n + (r.approvedQuantity ?? r.quantity), 0);
  const who = joinUnique(g.reqs.map((r) => r.requestorName));
  return [
    String(i + 1),
    g.itemCode,
    g.title,
    [g.item?.maker, g.item?.model].filter(Boolean).join(' / '),
    `${qty} ${g.unit}`,
    earliest(g.reqs.map((r) => r.targetDeliveryDate)) ?? '',
    `${g.reqs.map((r) => r.code).join(', ')}${who ? ` (${who})` : ''}`,
  ];
}

function mailTable(groups: readonly MailGroup[]): string {
  const hasStopReason = groups.some((g) => Boolean(g.stopReason));
  if (!hasStopReason) return itemsTable(groups.map(itemRow), ITEM_COLUMNS);
  if (groups.every((g) => g.reqs.length === 0)) {
    return itemsTable(
      groups.map((g, i) => [String(i + 1), g.itemCode, g.title, g.stopReason ?? '']),
      STOP_PO_COLUMNS,
    );
  }
  return itemsTable(
    groups.map((g, i) => {
      const r = itemRow(g, i);
      return [r[0], r[1], r[2], r[3], g.stopReason ?? '', r[4], r[5], r[6]];
    }),
    ACTIVE_CODE_COLUMNS,
  );
}

/** A mail ready for the webmail: addresses, subject, the HTML and its plain text. */
export interface ListMail {
  to: string[];
  cc: string[];
  subject: string;
  html: string;
  text: string;
}

const addresses = (s: string | undefined) => (s ?? '').split(/[;,]/).map((x) => x.trim()).filter(Boolean);

function mailVars(groups: readonly MailGroup[], to: SourcingContact, lecName: string): MailVars {
  const reqs = groups.flatMap((g) => g.reqs);
  const one = groups.length === 1 ? groups[0] : undefined;
  return {
    code: groups.map((g) => g.itemCode).join(', '),
    description: one?.title,
    maker: one?.item?.maker,
    model: one?.item?.model,
    qty: one ? reqs.reduce((n, r) => n + (r.approvedQuantity ?? r.quantity), 0) : undefined,
    unit: one?.unit,
    requestor: joinUnique(reqs.map((r) => r.requestorName)),
    team: joinUnique(reqs.map((r) => r.department)),
    process: joinUnique(reqs.map((r) => r.processStep)),
    reason: joinUnique(reqs.map((r) => r.demandType)),
    needed_by: earliest(reqs.map((r) => r.targetDeliveryDate)),
    usage_start: earliest(reqs.map((r) => r.usageStart)),
    lec: lecName,
    req: reqs.map((r) => r.code).join(', '),
    contact: to.name,
    count: groups.length,
  };
}

/**
 * One mail to one contact listing every code asked from them, as a table, and the sender's
 * signature. A saved template without {items} still gets the list, after its body.
 */
export function listMail(tpl: MailTemplate, groups: readonly MailGroup[], to: SourcingContact, lecName: string, signature = ''): ListMail {
  const vars = mailVars(groups, to, lecName);
  const body = textToHtml(tpl.body);
  const withItems = body.includes('{items}') ? body : `${body}<p>{items}</p>`;
  const html = mailDocument(fillHtml(withItems, vars, mailTable(groups)), signature);
  return { to: addresses(to.email), cc: addresses(to.cc), subject: fillTemplate(tpl.subject, vars), html, text: htmlToText(html) };
}

/** Who gets which codes: each code goes to the first contact handling its catalog group. */
export function planMails(groups: readonly MailGroup[], contacts: SourcingContacts, role: ContactRole): { mails: { to: SourcingContact; groups: MailGroup[] }[]; missing: MailGroup[] } {
  const mails = new Map<string, { to: SourcingContact; groups: MailGroup[] }>();
  const missing: MailGroup[] = [];
  for (const g of groups) {
    const to = contactsFor(contacts, role, g.item?.catalog_group)[0];
    if (!to) {
      missing.push(g);
      continue;
    }
    const m = mails.get(to.employeeId) ?? { to, groups: [] };
    m.groups.push(g);
    mails.set(to.employeeId, m);
  }
  return { mails: [...mails.values()], missing };
}

/** What EMS shows now for a code LEC is waiting on: Stop PO lifted, a registered unit price. */
export function emsFindings(
  req: { activeCode?: { status: string }; quote?: { status: string; emsStatus?: string } },
  item: { interlock_stop_po?: boolean; unit_price_sp: number; unit_price_status_code?: string } | null,
): { active: boolean; price?: number; emsStatus?: string } {
  if (!item) return { active: false };
  const active = Boolean(req.activeCode && req.activeCode.status !== 'ACTIVE' && !item.interlock_stop_po);
  const open = Boolean(req.quote && req.quote.status !== 'RECEIVED');
  const priced = hasPrice(item.unit_price_status_code) && item.unit_price_sp > 0;
  // A new EMS price status (RFQ requested, in progress, complete) is worth recording on its own.
  const st = item.unit_price_status_code;
  return { active, price: open && priced ? item.unit_price_sp : undefined, emsStatus: open && st && st !== req.quote?.emsStatus ? st : undefined };
}

/** The purchase team: active purchasers for every catalog group. They assign purchasers to codes. */
export const purchaseTeam = (contacts: SourcingContacts) => (contacts.PURCHASER ?? []).filter((c) => c.active && !c.scope.length);

/** The purchaser Settings gives for a catalog group (one handling that group). */
export function groupPurchaser(contacts: SourcingContacts, catalogGroup?: string): SourcingContact | undefined {
  const g = (catalogGroup ?? '').toLowerCase();
  return (contacts.PURCHASER ?? []).find((c) => c.active && c.scope.some((s) => s.toLowerCase() === g));
}

/** A contact by name (the name recorded on the requisition). */
export const contactNamed = (contacts: SourcingContacts, role: ContactRole, name?: string) => (contacts[role] ?? []).find((c) => c.active && c.name === name);

/** Placeholders of a mail template that are not MAIL_VARS (typos stay as typed in the mail). */
export function unknownMailVars(text: string): string[] {
  const known = new Set<string>(MAIL_VARS);
  const out = new Set<string>();
  for (const m of text.matchAll(/\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g)) if (!known.has(m[1])) out.add(m[1]);
  return [...out];
}

/** EMS purchaser assignment of a code (POST /api/v1/items/buyers). */
export interface ItemBuyer {
  item: string;
  buyer_id: string;
  buyer_name: string;
  po_ownership: string;
}

/**
 * The Settings purchaser a code is assigned to in EMS: the company buys it itself (PO ownership empty)
 * and its buyer is one of our active purchasers, matched by EMS personId (names repeat in EMS).
 */
export function assignedPurchaser(buyer: ItemBuyer | undefined, contacts: SourcingContacts): SourcingContact | undefined {
  if (!buyer || buyer.po_ownership.trim() || !buyer.buyer_id.trim()) return undefined;
  return (contacts.PURCHASER ?? []).find((c) => c.active && c.emsPersonId === buyer.buyer_id.trim());
}

export type AssignVerdict =
  | { state: 'ASSIGNED'; to: SourcingContact }
  | { state: 'OUTSIDE'; owner: string; buyer: string }
  | { state: 'OTHER_BUYER'; buyer: string }
  | { state: 'NO_BUYER' };

/** What EMS says about the purchaser of a code, in the words the LEC acts on. */
export function assignVerdict(buyer: ItemBuyer | undefined, contacts: SourcingContacts): AssignVerdict {
  if (!buyer || !buyer.buyer_id.trim()) return { state: 'NO_BUYER' };
  const name = buyer.buyer_name || buyer.buyer_id;
  if (buyer.po_ownership.trim()) return { state: 'OUTSIDE', owner: buyer.po_ownership.trim(), buyer: name };
  const to = assignedPurchaser(buyer, contacts);
  return to ? { state: 'ASSIGNED', to } : { state: 'OTHER_BUYER', buyer: name };
}
