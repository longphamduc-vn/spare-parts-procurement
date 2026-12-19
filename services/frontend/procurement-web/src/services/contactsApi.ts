/**
 * Purchase-side contacts on procurement-api (/api/v1/contacts, design v7): a person with tasks
 * (`duties`). The app still reads them as Master Code and Purchaser lists (`SourcingContacts`);
 * the tasks of a person are one set, so saving or removing one role keeps their other tasks.
 */
import { DUTIES, functionOf } from '../utils/duties';
import type { ContactRole, SourcingContact, SourcingContacts } from '../utils/sourcing';
import { request, type EmsEmployee, type EmsEmployeeSearch } from './procurementApi';

export interface ApiContact {
  employee_no: string;
  name: string;
  email: string;
  job_title: string;
  ems_person_id: string;
  /** Task codes (contact_duty). */
  duties: string[];
  /** Mailed instead of `email` when set (a shared mailbox). */
  contact_email: string;
  contact_cc: string;
  is_active: boolean;
  updated_at: string;
}

export interface ApiContactFunction {
  code: string;
  name: string;
  duties: { code: string; name: string; has_mail: boolean }[];
}

/** What a save sends; name, e-mail and EMS person id only count for a person not in People yet. */
export interface ApiContactIn {
  duties: string[];
  contact_email: string;
  contact_cc: string;
  is_active?: boolean;
  name: string;
  email: string;
  ems_person_id: string;
}

export interface ContactsRefresh {
  updated: string[];
  /** Contacts the stored directory does not hold. */
  not_found: string[];
  directory_synced_at: string | null;
}

const asContact = (c: ApiContact): SourcingContact => ({
  employeeId: c.employee_no,
  name: c.name,
  email: c.contact_email || c.email,
  cc: c.contact_cc || undefined,
  active: c.is_active,
  emsPersonId: c.ems_person_id || undefined,
  handlesQuote: c.duties.includes('QUOTE'),
  assigns: c.duties.includes('ASSIGN'),
});

/** The contacts by role: a person with a Purchaser task is a Purchaser, with a Master Code task a Master Code. */
export const contactsFromApi = (items: readonly ApiContact[]): SourcingContacts => {
  const out: SourcingContacts = { MASTER_CODE: [], PURCHASER: [] };
  for (const c of items) {
    for (const role of ['MASTER_CODE', 'PURCHASER'] as const) {
      if (c.duties.some((d) => functionOf(d) === role)) out[role].push(asContact(c));
    }
  }
  return out;
};

const withoutRole = (duties: readonly string[], role: ContactRole) => duties.filter((d) => functionOf(d) !== role);

/** The person's tasks with `role` set from `contact`: a Purchaser keeps their tasks, Quote follows `handlesQuote`. */
export function dutiesWith(duties: readonly string[], role: ContactRole, contact: SourcingContact): string[] {
  const others = withoutRole(duties, role);
  if (role === 'MASTER_CODE') return [...others, ...DUTIES.MASTER_CODE];
  const kept = duties.filter((d) => functionOf(d) === 'PURCHASER' && d !== 'QUOTE');
  const base = kept.length ? kept : ['ASSIGN', 'ACTIVE_PRICE'];
  return [...others, ...base, ...(contact.handlesQuote ? ['QUOTE'] : [])];
}

const bodyOf = (contact: SourcingContact, duties: string[]): ApiContactIn => ({
  duties,
  contact_email: contact.email,
  contact_cc: contact.cc ?? '',
  is_active: contact.active,
  name: contact.name,
  email: contact.email.split(';')[0] ?? '',
  ems_person_id: contact.emsPersonId ?? '',
});

const keyOf = (employeeNo: string) => encodeURIComponent(employeeNo.trim().toUpperCase());

const list = (token: string) => request<{ items: ApiContact[]; functions: ApiContactFunction[] }>('/api/v1/contacts', { token });

const put = (token: string, employeeNo: string, body: ApiContactIn) =>
  request<ApiContact>(`/api/v1/contacts/${keyOf(employeeNo)}`, { method: 'PUT', token, body });

const del = (token: string, employeeNo: string) => request<void>(`/api/v1/contacts/${keyOf(employeeNo)}`, { method: 'DELETE', token });

/** Takes `role` away from a stored contact: their other tasks stay; none left, they stop being a contact. */
async function dropRole(token: string, stored: ApiContact | undefined, role: ContactRole): Promise<void> {
  if (!stored) return;
  const rest = withoutRole(stored.duties, role);
  if (!rest.length) return del(token, stored.employee_no);
  await put(token, stored.employee_no, { ...bodyOf(asContact(stored), rest), contact_email: stored.contact_email });
}

const find = (items: readonly ApiContact[], employeeNo: string) =>
  items.find((c) => c.employee_no === employeeNo.trim().toUpperCase());

export const contactsApi = {
  list,
  /** Stores one person's contact as given (Settings › Contacts saves its changed lines this way). */
  put,
  /** The person stops being a contact: tasks and contact addresses go. */
  delete: del,
  /** Saves `contact` under `role`, in place of `replacing` (the row as it was opened). */
  save: async (token: string, role: ContactRole, contact: SourcingContact, replacing?: { role: ContactRole; employeeId: string }) => {
    const { items } = await list(token);
    if (replacing && (replacing.role !== role || replacing.employeeId !== contact.employeeId)) {
      const was = find(items, replacing.employeeId);
      if (replacing.employeeId === contact.employeeId && was) was.duties = withoutRole(was.duties, replacing.role);
      else await dropRole(token, was, replacing.role);
    }
    const stored = find(items, contact.employeeId);
    return put(token, contact.employeeId, bodyOf(contact, dutiesWith(stored?.duties ?? [], role, contact)));
  },
  remove: async (token: string, role: ContactRole, employeeNo: string) => {
    const { items } = await list(token);
    await dropRole(token, find(items, employeeNo), role);
  },
  /** The EMS directory, for whoever may change the contacts. */
  emsSearch: (token: string, search: EmsEmployeeSearch) =>
    request<{ employees: EmsEmployee[] }>('/api/v1/contacts/ems-search', { method: 'POST', token, body: search }),
  /** Name, e-mail and EMS ID of every contact from the stored EMS directory (no EMS call). */
  emsRefresh: (token: string) =>
    request<ContactsRefresh>('/api/v1/contacts/ems-refresh', { method: 'POST', token }),
};
