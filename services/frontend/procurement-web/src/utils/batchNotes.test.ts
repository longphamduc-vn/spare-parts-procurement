import { describe, expect, it } from 'vitest';
import { applyBatchNote } from './batchNotes';
import type { RequisitionItem } from '../types/requisition';

const req = (id: string) => ({ id, feedbacks: [] }) as unknown as RequisitionItem;

describe('applyBatchNote', () => {
  it('changes only the selected requisitions and leaves a reviewer note on each', () => {
    const before = [req('a'), req('b')];
    const after = applyBatchNote(before, ['b'], { name: 'LEC', employeeId: 'E1' }, 'mail', 'PROVIDE_INFO',
      (r) => ({ patch: { emailNotified: true }, message: `mail ${r.id}` }), '2026-12-14T00:00:00.000Z');
    expect(after[0]).toBe(before[0]);
    expect(after[1]).toMatchObject({ emailNotified: true });
    expect(after[1].feedbacks).toEqual([expect.objectContaining({
      author: 'LEC', employeeId: 'E1', role: 'REVIEWER', message: 'mail b', actionTaken: 'PROVIDE_INFO', timestamp: '2026-12-14T00:00:00.000Z',
    })]);
  });
});
