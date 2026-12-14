import { hasPrice } from './qcodeVerdict';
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

export const DEFAULT_TEMPLATES: Record<MailKind, MailTemplate> = {
  ACTIVE_CODE: {
    subject: '[Active Code] {count} code(s) - {team}',
    body: 'Dear {contact},\n\nPlease activate again the codes below (Stop PO in EMS) so that they can be purchased.\n\n{items}\n\nThank you,\n{lec}',
  },
  QUOTE: {
    subject: '[Request price] {count} code(s) - {team}',
    body: 'Dear {contact},\n\nThe RFQ for the codes below is requested in EMS. Please register their unit price in EMS.\n\n{items}\n\nThank you,\n{lec}',
  },
  ASSIGN: {
    subject: '[Assign purchaser] {count} code(s) - {team}',
    body: 'Dear {contact},\n\nThe codes below have no price and no purchaser. Please assign a purchaser to them.\n\n{items}\n\nThank you,\n{lec}',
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

/** mailto: link that opens the mail program with the message ready to send. */
export function mailtoLink(to: string, cc: string | undefined, subject: string, body: string): string {
  const q = [cc ? `cc=${encodeURIComponent(cc)}` : '', `subject=${encodeURIComponent(subject)}`, `body=${encodeURIComponent(body)}`].filter(Boolean);
  return `mailto:${encodeURIComponent(to).replace(/%40/g, '@').replace(/%3B/gi, ';')}?${q.join('&')}`;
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
}

/** One line of the list: code, description, maker / model, total quantity, need date, requisitions. */
export function itemLine(g: MailGroup, i: number): string {
  const qty = g.reqs.reduce((n, r) => n + (r.approvedQuantity ?? r.quantity), 0);
  const mm = [g.item?.maker, g.item?.model].filter(Boolean).join(' / ');
  const by = earliest(g.reqs.map((r) => r.targetDeliveryDate));
  const who = joinUnique(g.reqs.map((r) => r.requestorName));
  return [
    `${i + 1}. ${g.itemCode} - ${g.title}`,
    mm,
    `${qty} ${g.unit}`,
    by ? `needed by ${by}` : '',
    `${g.reqs.map((r) => r.code).join(', ')}${who ? ` (${who})` : ''}`,
  ]
    .filter(Boolean)
    .join(' | ');
}

/**
 * One mail to one contact listing every code asked from them. A saved template without {items}
 * still gets the list, after its body.
 */
export function listMail(tpl: MailTemplate, groups: readonly MailGroup[], to: SourcingContact, lecName: string): string {
  const reqs = groups.flatMap((g) => g.reqs);
  const one = groups.length === 1 ? groups[0] : undefined;
  const vars: MailVars = {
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
    items: groups.map(itemLine).join('\n'),
    count: groups.length,
  };
  const body = tpl.body.includes('{items}') ? tpl.body : `${tpl.body}\n\n{items}`;
  return mailtoLink(to.email, to.cc, fillTemplate(tpl.subject, vars), fillTemplate(body, vars));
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
