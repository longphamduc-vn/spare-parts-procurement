/** Master Code and Purchaser contacts on procurement-api (/api/v1/contacts): one table, as People. */
import type { ContactRole, SourcingContact, SourcingContacts } from '../utils/sourcing';
import { request, type EmsEmployee, type EmsEmployeeSearch } from './procurementApi';

export interface ApiContact {
  role: ContactRole;
  employee_no: string;
  name: string;
  email: string;
  cc: string;
  scope: string[];
  active: boolean;
  ems_person_id: string;
  handles_quote?: boolean;
  /** "ROLE/EMPLOYEE_NO" of the row as it was opened; empty for a new contact. */
  replacing?: string;
}

export interface ContactsRefresh {
  updated: string[];
  /** Contacts the stored directory does not hold. */
  not_found: string[];
  directory_synced_at: string | null;
}

export const contactsFromApi = (items: readonly ApiContact[]): SourcingContacts => {
  const out: SourcingContacts = { MASTER_CODE: [], PURCHASER: [] };
  for (const c of items) {
    out[c.role]?.push({
      employeeId: c.employee_no,
      name: c.name,
      email: c.email,
      cc: c.cc || undefined,
      scope: c.scope,
      active: c.active,
      emsPersonId: c.ems_person_id || undefined,
      handlesQuote: c.handles_quote ?? false,
    });
  }
  return out;
};

export const contactToApi = (role: ContactRole, c: SourcingContact, replacing?: { role: ContactRole; employeeId: string }): ApiContact => ({
  role,
  employee_no: c.employeeId,
  name: c.name,
  email: c.email,
  cc: c.cc ?? '',
  scope: c.scope,
  active: c.active,
  ems_person_id: c.emsPersonId ?? '',
  handles_quote: role === 'PURCHASER' ? Boolean(c.handlesQuote) : false,
  replacing: replacing ? `${replacing.role}/${replacing.employeeId}` : '',
});

export const contactsApi = {
  list: (token: string) => request<{ items: ApiContact[] }>('/api/v1/contacts', { token }),
  save: (token: string, contact: ApiContact) => request<ApiContact>('/api/v1/contacts', { method: 'PUT', token, body: contact }),
  remove: (token: string, role: ContactRole, employeeNo: string) =>
    request<void>(`/api/v1/contacts/${role}/${encodeURIComponent(employeeNo)}`, { method: 'DELETE', token }),
  /** The EMS directory, for whoever may change the contacts. */
  emsSearch: (token: string, search: EmsEmployeeSearch) =>
    request<{ employees: EmsEmployee[] }>('/api/v1/contacts/ems-search', { method: 'POST', token, body: search }),
  /** Name, e-mail and EMS ID of every contact from the stored EMS directory (no EMS call). */
  emsRefresh: (token: string) =>
    request<ContactsRefresh>('/api/v1/contacts/ems-refresh', { method: 'POST', token }),
};
