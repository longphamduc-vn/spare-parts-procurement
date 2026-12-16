import { describe, expect, it } from 'vitest';
import type { EmsEmployee } from '../../../services/procurementApi';
import type { PersonnelMember } from '../../../types/personnel';
import type { SourcingContact, SourcingContacts } from '../../../utils/sourcing';
import { contactRows } from './contactModel';
import { CONTACT_IMPORT_COLUMNS, contactErrorRows, contactExportRows, contactImportPreview, emsSaves, importSaves } from './contactsImportFormat';

const PAT: SourcingContact = { employeeId: 'EMP-S007', name: 'Pat', email: 'pat@example.com', cc: 'desk@example.com', scope: ['Q4'], active: true, emsPersonId: '7', handlesQuote: true };
const EXISTING: SourcingContacts = { MASTER_CODE: [], PURCHASER: [PAT] };
const PEOPLE = [{ employeeId: 'EMP-S001', name: 'Nguyen Van An', email: 'an@example.com' }] as PersonnelMember[];
const TEXTS = {
  role: 'bad role',
  employeeNo: 'no number',
  notInPeople: (no: string) => `${no} not in People`,
  badEmail: 'bad e-mail',
  repeated: (no: string) => `${no} twice`,
};
const preview = (text: string) => contactImportPreview(text, EXISTING, PEOPLE, TEXTS);

describe('contact import', () => {
  it('reads the template layout, fills a blank name and e-mail from People and marks updates', () => {
    const p = preview(['Role\tEmployee no.\tName\tE-mail', 'Master code\temp-s001\t\t', 'Purchaser\tEMP-S007\tPat Tran\tpat.tran@example.com'].join('\n'));
    expect(p.hasHeader).toBe(true);
    expect(p.rows.map((r) => [r.line, r.role, r.name, r.update, r.errors])).toEqual([
      [2, 'MASTER_CODE', 'Nguyen Van An', false, []],
      [3, 'PURCHASER', 'Pat Tran', true, []],
    ]);
    // Blank flags: active yes, quotation no; the EMS ID of the contact stays.
    expect(p.rows[1].contact).toMatchObject({ active: true, handlesQuote: false, emsPersonId: '7', email: 'pat.tran@example.com' });
    expect(importSaves(p.rows).map((s) => [s.role, s.contact.employeeId, s.replacing?.contact.employeeId])).toEqual([
      ['MASTER_CODE', 'EMP-S001', undefined],
      ['PURCHASER', 'EMP-S007', 'EMP-S007'],
    ]);
  });

  it('says what is wrong with a row and offers the rows with errors under the template header', () => {
    const p = preview(['Buyer\tEMP-S001', 'Purchaser\t', 'Purchaser\tEMP-S404', 'Purchaser\tEMP-S001\tAn\tnot-a-mail', 'Purchaser\tEMP-S001\tAn\tan@example.com', 'Purchaser\tEMP-S001'].join('\n'));
    expect(p.hasHeader).toBe(false);
    expect(p.rows.map((r) => r.errors)).toEqual([['bad role'], ['no number'], ['EMP-S404 not in People'], ['bad e-mail'], ['EMP-S001 twice'], ['EMP-S001 twice']]);
    expect(importSaves(p.rows)).toEqual([]);
    const errors = contactErrorRows(p);
    expect(errors[0].slice(0, CONTACT_IMPORT_COLUMNS.length)).toEqual([...CONTACT_IMPORT_COLUMNS]);
    expect(errors).toHaveLength(7);
  });

  it('exports the rows as the import reads them back', () => {
    const exported = contactExportRows(contactRows(EXISTING));
    const back = preview(exported.map((r) => r.join('\t')).join('\n'));
    expect(back.rows[0].contact).toEqual(PAT);
  });

  it('keeps what was set by hand when a contact is picked in EMS again', () => {
    const ems = { employee_no: 'emp-s007', name: 'Pat Tran', email: 'pat.tran@example.com', ems_person_id: '8' } as EmsEmployee;
    const [again] = emsSaves('PURCHASER', [ems], EXISTING);
    expect(again.contact).toEqual({ ...PAT, name: 'Pat Tran', email: 'pat.tran@example.com', emsPersonId: '8' });
    expect(again.replacing?.contact).toBe(PAT);
    const [fresh] = emsSaves('MASTER_CODE', [ems], EXISTING);
    expect(fresh).toMatchObject({ replacing: undefined, contact: { scope: [], active: true, cc: undefined } });
  });
});
