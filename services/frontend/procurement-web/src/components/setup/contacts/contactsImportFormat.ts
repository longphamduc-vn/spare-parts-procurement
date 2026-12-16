import type { EmsEmployee } from '../../../services/procurementApi';
import type { PersonnelMember } from '../../../types/personnel';
import { parseDelimited, stampedFileName } from '../../../utils/csv';
import { errorRowsTable } from '../../../utils/importErrors';
import type { ContactRole, SourcingContact, SourcingContacts } from '../../../utils/sourcing';
import { splitList, type ContactRow } from './contactModel';
import type { ContactSave } from './useSourcingContacts';

/** Column keys and titles of the template, the export and the import, in this order. */
export const CONTACT_IMPORT_KEYS = ['role', 'employeeNo', 'name', 'email', 'cc', 'scope', 'active', 'handlesQuote'] as const;
export const CONTACT_IMPORT_COLUMNS = ['Role', 'Employee no.', 'Name', 'E-mail', 'CC', 'Catalog groups', 'Active', 'Responsible for quotation'] as const;
const ROLE_TITLE: Record<ContactRole, string> = { MASTER_CODE: 'Master Code', PURCHASER: 'Purchaser' };

export const CONTACT_TEMPLATE: readonly (readonly string[])[] = [
  CONTACT_IMPORT_COLUMNS,
  ['Purchaser', 'EMP-S001', 'Nguyen Van An', 'an.nguyen@example.com', '', 'Q4; Q5', 'Yes', 'Yes'],
  ['Master Code', 'EMP-S002', '', '', 'desk@example.com', '', 'Yes', ''],
];

export const contactTemplateFile = () => ({ fileName: stampedFileName('contacts_template', 'xlsx'), rows: CONTACT_TEMPLATE });

const yesNo = (v: boolean | undefined) => (v ? 'Yes' : 'No');

/** The rows shown, as the import reads them back. */
export const contactExportRows = (rows: readonly ContactRow[]): string[][] => [
  [...CONTACT_IMPORT_COLUMNS],
  ...rows.map(({ role, contact: c }) => [
    ROLE_TITLE[role], c.employeeId, c.name, c.email, c.cc ?? '', c.scope.join('; '), yesNo(c.active), role === 'PURCHASER' ? yesNo(c.handlesQuote) : '',
  ]),
];

/** A contact from the EMS directory; what is set by hand (CC, groups, active, quotation) stays. */
export const contactFromEms = (e: EmsEmployee, kept?: SourcingContact): SourcingContact => ({
  employeeId: e.employee_no.trim().toUpperCase(),
  name: e.name.trim() || kept?.name || '',
  email: e.email.trim() || kept?.email || '',
  cc: kept?.cc,
  scope: kept?.scope ?? [],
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

export interface ContactImportRow {
  line: number;
  role?: ContactRole;
  employeeNo: string;
  name: string;
  /** In the list already under that role: the row changes it. */
  update: boolean;
  contact?: SourcingContact;
  errors: string[];
}

export interface ContactImportPreview {
  table: string[][];
  hasHeader: boolean;
  rows: ContactImportRow[];
}

/** The messages a row can get, translated by the caller. */
export interface ContactImportTexts {
  role: string;
  employeeNo: string;
  notInPeople: (no: string) => string;
  badEmail: string;
  repeated: (no: string) => string;
}

const EMAIL = /^[^@\s]+@[^@\s]+$/;
const roleOf = (text: string): ContactRole | undefined => {
  const key = text.trim().toUpperCase().replace(/[\s_]+/g, '');
  return key === 'MASTERCODE' ? 'MASTER_CODE' : key === 'PURCHASER' ? 'PURCHASER' : undefined;
};
const flag = (text: string, blank: boolean) => (text.trim() ? /^(y|yes|true|1|x|có)$/i.test(text.trim()) : blank);

/**
 * The pasted table checked row by row. A blank name or e-mail comes from People (the EMS ID is
 * left to Refresh from EMS, which reads the stored directory instead of searching EMS per row).
 */
export function contactImportPreview(text: string, existing: SourcingContacts, people: readonly PersonnelMember[], msg: ContactImportTexts): ContactImportPreview {
  const table = text.trim() ? parseDelimited(text) : [];
  const hasHeader = !!table.length && !roleOf(table[0][0] ?? '') && /role/i.test(table[0][0] ?? '');
  const byNo = new Map(people.map((p) => [p.employeeId.toUpperCase(), p]));
  const seen = new Set<string>();
  const rows = table.slice(hasHeader ? 1 : 0).map((cols, i): ContactImportRow => {
    const [roleText = '', noText = '', name = '', email = '', cc = '', scope = '', active = '', quote = ''] = cols;
    const role = roleOf(roleText);
    const employeeNo = noText.trim().toUpperCase();
    const kept = role ? existing[role]?.find((c) => c.employeeId === employeeNo) : undefined;
    const person = byNo.get(employeeNo);
    const contact: SourcingContact = {
      employeeId: employeeNo,
      name: name.trim() || person?.name || kept?.name || '',
      email: splitList(email).join(';') || person?.email || kept?.email || '',
      cc: splitList(cc).join(';') || undefined,
      scope: splitList(scope),
      active: flag(active, true),
      emsPersonId: kept?.emsPersonId,
      handlesQuote: role === 'PURCHASER' ? flag(quote, false) : undefined,
    };
    const errors = [
      !role && msg.role,
      !employeeNo && msg.employeeNo,
      employeeNo && (!contact.name || !contact.email) && msg.notInPeople(employeeNo),
      contact.email && ![...splitList(contact.email), ...splitList(contact.cc ?? '')].every((e) => EMAIL.test(e)) && msg.badEmail,
      role && employeeNo && seen.has(`${role}:${employeeNo}`) && msg.repeated(employeeNo),
    ].filter((e): e is string => !!e);
    if (role && employeeNo) seen.add(`${role}:${employeeNo}`);
    return { line: i + (hasHeader ? 2 : 1), role, employeeNo, name: contact.name, update: !!kept, contact: errors.length ? undefined : contact, errors };
  });
  return { table, hasHeader, rows };
}

/** Rows with errors to download; a paste without a header gets the template's. */
export function contactErrorRows(preview: ContactImportPreview): string[][] {
  const withErrors = new Map(preview.rows.filter((r) => r.errors.length).map((r) => [r.line, r.errors]));
  if (preview.hasHeader) return errorRowsTable(preview.table, withErrors);
  return errorRowsTable([[...CONTACT_IMPORT_COLUMNS], ...preview.table], new Map([...withErrors].map(([line, errs]) => [line + 1, errs])));
}

/** The valid rows of an import; a row of a contact in the list replaces it. */
export const importSaves = (rows: readonly ContactImportRow[]): ContactSave[] =>
  rows.flatMap((r) => (r.role && r.contact ? [{ role: r.role, contact: r.contact, replacing: r.update ? { role: r.role, contact: r.contact } : undefined }] : []));
