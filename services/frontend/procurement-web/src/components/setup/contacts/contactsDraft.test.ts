import { describe, expect, it } from 'vitest';
import type { ApiContact } from '../../../services/contactsApi';
import {
  EMPTY_DRAFT, bodyOf, changeCount, chipCounts, contactCsvRows, contactLines, matchesFind, problemOf, valuesOf, withDeleted, withEdit,
} from './contactsDraft';

const contact = (employee_no: string, over: Partial<ApiContact> = {}): ApiContact => ({
  employee_no, name: `Person ${employee_no}`, email: `${employee_no.toLowerCase()}@example.com`, job_title: 'Buyer',
  ems_person_id: '', duties: ['QUOTE'], contact_email: '', contact_cc: '', is_active: true, updated_at: '', ...over,
});
const items = [
  contact('EMP-S001', { ems_person_id: '11', duties: ['ASSIGN', 'QUOTE'] }),
  contact('EMP-S002', { duties: ['APPRAISE'], contact_email: 'emp-s002@example.com' }),
  contact('EMP-S003', { duties: ['ACTIVE_CODE'], is_active: false }),
];

describe('contactsDraft', () => {
  it('keeps edits until saved and drops an edit back to the stored values', () => {
    let draft = withEdit(EMPTY_DRAFT, items[0], { contactCc: 'cc@example.com' });
    expect(changeCount(draft)).toBe(1);
    expect(contactLines(items, draft)[0]).toMatchObject({ changed: true, values: { contactCc: 'cc@example.com' } });
    draft = withEdit(draft, items[0], { contactCc: '' });
    expect(changeCount(draft)).toBe(0);
    draft = withDeleted(draft, ['EMP-S002'], true);
    expect(contactLines(items, draft)[1].deleted).toBe(true);
    expect(changeCount(withDeleted(draft, ['EMP-S002'], false))).toBe(0);
  });

  it('treats the person\'s own address as no contact address', () => {
    expect(valuesOf(items[1]).contactEmail).toBe('');
  });

  it('refuses a line without a duty or with a bad address', () => {
    const v = valuesOf(items[0]);
    expect(problemOf(v)).toBeNull();
    expect(problemOf({ ...v, duties: [] })).toBe('sourcing.setup.edit.needsDuty');
    expect(problemOf({ ...v, contactCc: 'not-an-address' })).toBe('sourcing.badEmail');
    expect(bodyOf(items[0], { ...v, contactCc: ' a@x , b@x ' }).contact_cc).toBe('a@x;b@x');
  });

  it('counts the chips by duty function, EMS link and activity, and finds by duty', () => {
    const lines = contactLines(items, EMPTY_DRAFT);
    expect(chipCounts(lines)).toEqual({ all: 3, PURCHASER: 1, COST: 1, MASTER_CODE: 1, noEms: 2, inactive: 1 });
    expect(lines.filter((l) => matchesFind(l, 'appraise')).map((l) => l.key)).toEqual(['EMP-S002']);
  });

  it('exports one row per person as the grid shows it', () => {
    const rows = contactCsvRows(contactLines(items, EMPTY_DRAFT), (c) => c, (d) => d.toLowerCase());
    expect(rows[0]).toEqual(['employeeNo', 'name', 'title', 'duties', 'email', 'cc', 'emsId', 'active']);
    expect(rows[1]).toEqual(['EMP-S001', 'Person EMP-S001', 'Buyer', 'assign, quote', 'emp-s001@example.com', '', '11', 'Y']);
    expect(rows[3][7]).toBe('N');
  });
});
