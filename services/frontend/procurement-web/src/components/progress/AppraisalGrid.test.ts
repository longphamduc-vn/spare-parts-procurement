import { describe, expect, it } from 'vitest';
import type { RequisitionItem } from '../../types/requisition';
import { translator } from '../../i18n/translate';
import { saveAppraisal } from './AppraisalGrid';

const req = (code: string, o: Partial<RequisitionItem> = {}) => ({ id: code, code, demandType: 'BM', ...o }) as RequisitionItem;

describe('saveAppraisal', () => {
  it('reclassifies the reason group and marks over through the review rules, reporting refusals per row', () => {
    const calls: string[] = [];
    const review = (id: string, action: string, payload: object) => {
      calls.push(`${id} ${action} ${JSON.stringify(payload)}`);
      return id === 'R3' ? 'not at this step' : null;
    };
    const reqs = [req('R1'), req('R2', { overPurchase: true, overPurchaseReason: 'Setup' }), req('R3')];
    const errors = saveAppraisal(
      {
        upserts: [
          { key: 'R1', isNew: false, draft: { group: 'WEAR', over: true, overReason: 'Spare' } },
          { key: 'R2', isNew: false, draft: { group: '', over: false, overReason: '' } },
          { key: 'R3', isNew: false, draft: { group: 'PM', over: false, overReason: '' } },
          { key: 'X', isNew: true, draft: {} },
        ],
        deletes: ['R9'],
      },
      reqs,
      review,
      [],
      translator('vi'),
    );
    expect(calls).toEqual([
      'R1 RECLASSIFY {"changes":{"reasonGroup":"WEAR"}}',
      'R1 MARK_OVER {"overPurchase":true,"note":"Spare"}',
      'R2 MARK_OVER {"overPurchase":false}',
      'R3 RECLASSIFY {"changes":{"reasonGroup":"PM"}}',
    ]);
    expect(errors.map((e) => [e.key, e.field])).toEqual([
      ['R9', null],
      ['R3', 'group'],
      ['X', null],
    ]);
    // The refusals are in the user's language.
    expect(errors[0].message).toBe('Không xoá dòng ở đây: yêu cầu mua vẫn ở lại kỳ thẩm định');
  });
});
