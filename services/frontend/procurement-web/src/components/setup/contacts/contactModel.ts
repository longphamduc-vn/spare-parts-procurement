import { EMPTY_CONTACTS, type ContactRole, type SourcingContact, type SourcingContacts } from '../../../utils/sourcing';

export const CONTACT_ROLES: readonly ContactRole[] = ['MASTER_CODE', 'PURCHASER'];
export const CONTACT_CHIPS = ['all', 'MASTER_CODE', 'PURCHASER', 'noEms'] as const;
export type ContactChip = (typeof CONTACT_CHIPS)[number];

/** One contact as the page shows it: a person may be in both roles, so the id holds the role. */
export interface ContactRow {
  id: string;
  role: ContactRole;
  contact: SourcingContact;
}

/** "a; b, c" as ["a", "b", "c"]. */
export const splitList = (value: string): string[] => value.split(/[;,\n]/).map((s) => s.trim()).filter(Boolean);

export const contactRows = (all: SourcingContacts): ContactRow[] =>
  CONTACT_ROLES.flatMap((role) => (all[role] ?? []).map((contact) => ({ id: `${role}:${contact.employeeId}`, role, contact })));

export function matchesFind(row: ContactRow, find: string): boolean {
  const q = find.trim().toLowerCase();
  if (!q) return true;
  const c = row.contact;
  return [c.employeeId, c.name, c.email, c.cc ?? '', ...c.scope].some((v) => v.toLowerCase().includes(q));
}

export function matchesChip(row: ContactRow, chip: ContactChip): boolean {
  if (chip === 'noEms') return !row.contact.emsPersonId;
  return chip === 'all' || row.role === chip;
}

export function chipCounts(rows: readonly ContactRow[]): Record<ContactChip, number> {
  const counts = { all: 0, MASTER_CODE: 0, PURCHASER: 0, noEms: 0 };
  for (const r of rows) for (const chip of CONTACT_CHIPS) if (matchesChip(r, chip)) counts[chip] += 1;
  return counts;
}

/** The contacts with `contact` saved under `role`, in place of `replacing` (the row as it was opened). */
export function withContact(all: SourcingContacts, role: ContactRole, contact: SourcingContact, replacing?: Pick<ContactRow, 'role' | 'contact'>): SourcingContacts {
  const next = { ...EMPTY_CONTACTS, ...all };
  if (replacing) next[replacing.role] = next[replacing.role].filter((c) => c.employeeId !== replacing.contact.employeeId);
  const kept = next[role].filter((c) => c.employeeId !== contact.employeeId);
  return { ...next, [role]: [...kept, contact] };
}

export function withoutContact(all: SourcingContacts, row: Pick<ContactRow, 'role' | 'contact'>): SourcingContacts {
  const next = { ...EMPTY_CONTACTS, ...all };
  return { ...next, [row.role]: next[row.role].filter((c) => c.employeeId !== row.contact.employeeId) };
}

export const CONTACT_COLUMNS = ['role', 'employee_id', 'name', 'email', 'cc', 'catalog_groups', 'active', 'ems_person_id'] as const;

export const contactCsvRows = (rows: readonly ContactRow[]): string[][] => [
  [...CONTACT_COLUMNS],
  ...rows.map(({ role, contact: c }) => [role, c.employeeId, c.name, c.email, c.cc ?? '', c.scope.join('; '), c.active ? 'yes' : 'no', c.emsPersonId ?? '']),
];
