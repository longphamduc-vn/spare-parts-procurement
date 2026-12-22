import { describe, expect, it } from 'vitest';
import type { EmNoRecord } from '../types/equipment';
import type { RequisitionItem } from '../types/requisition';
import { earlierViDescription, emNoLocation, quoteSpecFor } from './quoteSpec';
import { quoteOnlyFields } from './requisitionPurpose';

const em: EmNoRecord = {
  id: 'e1', emNo: 'HWBMTL21EC0101', factory: 'HW', shop: 'B', groupLine: 'MTL', floor: '2', line: '#201',
  process: 'PA', machine: 'CLEAN', unit: 'LOADING', assembly: 'BUFFER', maker: 'MAKER-01', team: 'T1',
};

describe('quote spec from the EM No', () => {
  it('reads factory, floor and line as the location', () => {
    expect(emNoLocation(em)).toBe('HW, 2F, #201');
    expect(emNoLocation(undefined)).toBe('');
  });

  it('fills the maker and location from the EM No unless typed', () => {
    expect(quoteSpecFor({ chemical: 'Y' }, em)).toEqual({ chemical: 'Y', equipmentMaker: 'MAKER-01', location: 'HW, 2F, #201' });
    expect(quoteSpecFor({ equipmentMaker: 'TOP', location: 'Line 2' }, em)).toEqual({ equipmentMaker: 'TOP', location: 'Line 2' });
    expect(quoteSpecFor(undefined, undefined)).toEqual({ equipmentMaker: undefined, location: undefined });
  });

  it('goes on the quote requisition', () => {
    const fields = quoteOnlyFields({ quotePurpose: 'BUDGET', quoteDueDate: '2026-12-31', quoteSpec: { specOrder: 'STANDARD' } }, em);
    expect(fields.quoteSpec).toEqual({ specOrder: 'STANDARD', equipmentMaker: 'MAKER-01', location: 'HW, 2F, #201' });
  });
});

describe('earlierViDescription', () => {
  const req = (code: string, createdAt: string, viDescription?: string) =>
    ({ code: `REQ-${createdAt}`, itemCode: code, createdAt, quoteSpec: { viDescription, viSource: 'DRAFT', chemical: 'N' } }) as RequisitionItem;

  it('takes the newest text the same code was given, without the other fields', () => {
    const reqs = [req('Q1', '2026-11-01', 'old'), req('Q1', '2026-12-01', 'new'), req('Q1', '2026-12-05', ' '), req('Q2', '2026-12-09', 'other')];
    expect(earlierViDescription(reqs, 'Q1')).toEqual({ viDescription: 'new', viSource: 'DRAFT', viLinks: undefined });
    expect(earlierViDescription(reqs, 'Q3')).toBeUndefined();
  });
});
