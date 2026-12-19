/** Contacts of Settings edited in place: one line per person, changes kept until Save. */
import type { ApiContact, ApiContactIn } from '../../../services/contactsApi';
import { DUTY_FUNCTIONS, functionsOf, type DutyFunction } from '../../../utils/duties';
import { splitList } from './contactModel';

/** What the grid edits of a contact. */
export interface ContactValues {
  duties: string[];
  /** Mailed instead of the person's e-mail when set (a shared mailbox). */
  contactEmail: string;
  contactCc: string;
  isActive: boolean;
}

export interface ContactLine {
  key: string;
  contact: ApiContact;
  values: ContactValues;
  changed: boolean;
  deleted: boolean;
}

export interface ContactsDraft {
  edits: ReadonlyMap<string, ContactValues>;
  deleted: ReadonlySet<string>;
}

export const EMPTY_DRAFT: ContactsDraft = { edits: new Map(), deleted: new Set() };

export const valuesOf = (c: ApiContact): ContactValues => ({
  duties: [...c.duties],
  // The person's own address is the default: only a different one is a contact address.
  contactEmail: c.contact_email && c.contact_email !== c.email ? c.contact_email : '',
  contactCc: c.contact_cc,
  isActive: c.is_active,
});

const sameValues = (a: ContactValues, b: ContactValues): boolean =>
  a.duties.join() === b.duties.join() && a.contactEmail === b.contactEmail && a.contactCc === b.contactCc && a.isActive === b.isActive;

/** The draft with `patch` applied; an edit back to the stored values is dropped. */
export function withEdit(draft: ContactsDraft, contact: ApiContact, patch: Partial<ContactValues>): ContactsDraft {
  const stored = valuesOf(contact);
  const next = { ...(draft.edits.get(contact.employee_no) ?? stored), ...patch };
  const edits = new Map(draft.edits);
  if (sameValues(next, stored)) edits.delete(contact.employee_no);
  else edits.set(contact.employee_no, next);
  return { ...draft, edits };
}

export function withDeleted(draft: ContactsDraft, keys: readonly string[], deleted: boolean): ContactsDraft {
  const next = new Set(draft.deleted);
  for (const k of keys) if (deleted) next.add(k); else next.delete(k);
  return { ...draft, deleted: next };
}

export const contactLines = (items: readonly ApiContact[], draft: ContactsDraft): ContactLine[] =>
  items.map((c) => {
    const edit = draft.edits.get(c.employee_no);
    return { key: c.employee_no, contact: c, values: edit ?? valuesOf(c), changed: !!edit, deleted: draft.deleted.has(c.employee_no) };
  });

export const changeCount = (draft: ContactsDraft): number =>
  new Set([...draft.edits.keys(), ...draft.deleted]).size;

const EMAIL = /^[^@\s]+@[^@\s]+$/;

/** Why a line cannot be saved: a translation key, or null. */
export function problemOf(v: ContactValues): string | null {
  if (!v.duties.length) return 'sourcing.setup.edit.needsDuty';
  const addresses = [...splitList(v.contactEmail), ...splitList(v.contactCc)];
  return addresses.every((a) => EMAIL.test(a)) ? null : 'sourcing.badEmail';
}

export const bodyOf = (c: ApiContact, v: ContactValues): ApiContactIn => ({
  duties: v.duties,
  contact_email: splitList(v.contactEmail).join(';'),
  contact_cc: splitList(v.contactCc).join(';'),
  is_active: v.isActive,
  name: c.name,
  email: c.email,
  ems_person_id: c.ems_person_id,
});

export const CONTACT_CHIPS = ['all', ...DUTY_FUNCTIONS, 'noEms', 'inactive'] as const;
export type ContactChip = 'all' | DutyFunction | 'noEms' | 'inactive';

const isFunction = (chip: ContactChip): chip is DutyFunction => (DUTY_FUNCTIONS as readonly string[]).includes(chip);

export function matchesChip(line: ContactLine, chip: ContactChip): boolean {
  if (chip === 'all') return true;
  if (chip === 'noEms') return !line.contact.ems_person_id;
  if (chip === 'inactive') return !line.values.isActive;
  return isFunction(chip) && functionsOf(line.values.duties).includes(chip);
}

export function matchesFind(line: ContactLine, find: string): boolean {
  const q = find.trim().toLowerCase();
  if (!q) return true;
  const c = line.contact;
  const v = line.values;
  return [c.employee_no, c.name, c.email, c.job_title, c.ems_person_id, v.contactEmail, v.contactCc, ...v.duties].some((s) => !!s && s.toLowerCase().includes(q));
}

export function chipCounts(lines: readonly ContactLine[]): Record<ContactChip, number> {
  const out = Object.fromEntries(CONTACT_CHIPS.map((c) => [c, 0])) as Record<ContactChip, number>;
  for (const l of lines) for (const c of CONTACT_CHIPS) if (matchesChip(l, c)) out[c] += 1;
  return out;
}

/** Columns of the contacts CSV, in order; their titles are `sourcing.setup.csv.<key>`. */
export const CONTACT_CSV_COLUMNS = ['employeeNo', 'name', 'title', 'duties', 'email', 'cc', 'emsId', 'active'] as const;
export type ContactCsvColumn = (typeof CONTACT_CSV_COLUMNS)[number];

const csvValue = (l: ContactLine, c: ContactCsvColumn, duty: (code: string) => string): string => {
  switch (c) {
    case 'employeeNo': return l.contact.employee_no;
    case 'name': return l.contact.name;
    case 'title': return l.contact.job_title;
    case 'duties': return l.values.duties.map(duty).join(', ');
    case 'email': return l.values.contactEmail || l.contact.email;
    case 'cc': return l.values.contactCc;
    case 'emsId': return l.contact.ems_person_id;
    case 'active': return l.values.isActive ? 'Y' : 'N';
  }
};

/** The CSV of some contacts as the grid shows them: a title row, then one row per person. */
export const contactCsvRows = (lines: readonly ContactLine[], title: (c: ContactCsvColumn) => string, duty: (code: string) => string): string[][] =>
  [CONTACT_CSV_COLUMNS.map(title), ...lines.map((l) => CONTACT_CSV_COLUMNS.map((c) => csvValue(l, c, duty)))];
