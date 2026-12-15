import { describe, expect, it } from 'vitest';
import type { SourcingContact, SourcingContacts } from '../../../utils/sourcing';
import { chipCounts, contactCsvRows, contactRows, matchesFind, withContact, withoutContact } from './contactModel';

const person = (employeeId: string, over: Partial<SourcingContact> = {}): SourcingContact => ({
  employeeId, name: `Person ${employeeId}`, email: `${employeeId.toLowerCase()}@example.com`, scope: [], active: true, ...over,
});
const all: SourcingContacts = { MASTER_CODE: [person('E1', { emsPersonId: '11' })], PURCHASER: [person('E1'), person('E2', { scope: ['Q4'] })] };

describe('contactModel', () => {
  it('lists a person once per role and counts the chips', () => {
    const rows = contactRows(all);
    expect(rows.map((r) => r.id)).toEqual(['MASTER_CODE:E1', 'PURCHASER:E1', 'PURCHASER:E2']);
    expect(chipCounts(rows)).toEqual({ all: 3, MASTER_CODE: 1, PURCHASER: 2, noEms: 2 });
    expect(matchesFind(rows[2], 'q4')).toBe(true);
    expect(contactCsvRows(rows)[3]).toEqual(['PURCHASER', 'E2', 'Person E2', 'e2@example.com', '', 'Q4', 'yes', '']);
  });

  it('moves a contact to another role and removes one', () => {
    const [first] = contactRows(all);
    const moved = withContact(all, 'PURCHASER', person('E3'), first);
    expect(moved.MASTER_CODE).toEqual([]);
    expect(moved.PURCHASER.map((c) => c.employeeId)).toEqual(['E1', 'E2', 'E3']);
    expect(withoutContact(all, first).MASTER_CODE).toEqual([]);
  });
});
