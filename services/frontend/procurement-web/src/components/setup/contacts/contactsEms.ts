import type { EmsEmployee } from '../../../services/procurementApi';
import type { ContactRole, SourcingContact, SourcingContacts } from '../../../utils/sourcing';
import type { ContactSave } from './useSourcingContacts';

/** A contact from the EMS directory; what is set by hand (CC, active, quotation) stays. */
export const contactFromEms = (e: EmsEmployee, kept?: SourcingContact): SourcingContact => ({
  employeeId: e.employee_no.trim().toUpperCase(),
  name: e.name.trim() || kept?.name || '',
  email: e.email.trim() || kept?.email || '',
  cc: kept?.cc,
  active: kept?.active ?? true,
  emsPersonId: e.ems_person_id || kept?.emsPersonId,
  handlesQuote: kept?.handlesQuote,
});

/** The people picked in the EMS directory, saved under `role`; a contact there already is refreshed. */
export const emsSaves = (role: ContactRole, employees: readonly EmsEmployee[], existing: SourcingContacts): ContactSave[] =>
  employees.map((e) => {
    const kept = existing[role]?.find((c) => c.employeeId === e.employee_no.trim().toUpperCase());
    return { role, contact: contactFromEms(e, kept), replacing: kept && { role, contact: kept } };
  });
