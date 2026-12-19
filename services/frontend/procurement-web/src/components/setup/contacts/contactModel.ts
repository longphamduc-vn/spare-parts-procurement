import { EMPTY_CONTACTS, type ContactRole, type SourcingContact, type SourcingContacts } from '../../../utils/sourcing';

export const CONTACT_ROLES: readonly ContactRole[] = ['MASTER_CODE', 'PURCHASER'];
export const ROLE_LABEL: Record<ContactRole, string> = { MASTER_CODE: 'Master Code', PURCHASER: 'Purchaser' };

/** One contact as the page shows it: a person may be in both roles, so the id holds the role. */
export interface ContactRow {
  id: string;
  role: ContactRole;
  contact: SourcingContact;
}

/** "a; b, c" as ["a", "b", "c"]. */
export const splitList = (value: string): string[] => value.split(/[;,\n]/).map((s) => s.trim()).filter(Boolean);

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
