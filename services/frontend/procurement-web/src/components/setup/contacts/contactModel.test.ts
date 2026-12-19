import { describe, expect, it } from 'vitest';
import type { SourcingContact, SourcingContacts } from '../../../utils/sourcing';
import { splitList, withContact, withoutContact } from './contactModel';

const person = (employeeId: string, over: Partial<SourcingContact> = {}): SourcingContact => ({
  employeeId, name: `Person ${employeeId}`, email: `${employeeId.toLowerCase()}@example.com`, active: true, ...over,
});
const all: SourcingContacts = { MASTER_CODE: [person('E1', { emsPersonId: '11' })], PURCHASER: [person('E1'), person('E2')] };

describe('contactModel', () => {
  it('moves a contact to another role and removes one', () => {
    const first = { role: 'MASTER_CODE' as const, contact: all.MASTER_CODE[0] };
    const moved = withContact(all, 'PURCHASER', person('E3'), first);
    expect(moved.MASTER_CODE).toEqual([]);
    expect(moved.PURCHASER.map((c) => c.employeeId)).toEqual(['E1', 'E2', 'E3']);
    expect(withoutContact(all, first).MASTER_CODE).toEqual([]);
  });

  it('splits an address list on ; , and new lines', () => {
    expect(splitList(' a@x; b@x,\nc@x ;; ')).toEqual(['a@x', 'b@x', 'c@x']);
  });
});
