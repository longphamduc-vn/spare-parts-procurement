import { describe, expect, it } from 'vitest';
import { translations } from '../i18n/translations';
import {
  PURCHASE_REASONS, PURCHASE_REASON_GROUPS, REASON_FOR_SOURCE, WHY_NEW_OPTIONS,
  justificationIssues, justificationTexts, purchaseReasonOf,
} from './purchaseReasons';

const TEXT_KEYS = ['label', 'when', 'need', 'ifNot', 'qty', 'ref', 'example', 'confirmer'] as const;

describe('purchase reasons', () => {
  it('has unique codes, known groups and every text in both languages', () => {
    expect(new Set(PURCHASE_REASONS.map((r) => r.code)).size).toBe(PURCHASE_REASONS.length);
    for (const r of PURCHASE_REASONS) {
      expect(PURCHASE_REASON_GROUPS).toContain(r.group);
      for (const lang of ['en', 'vi'] as const) {
        const texts = (translations[lang].purchaseReason.reasons as Record<string, Record<string, string>>)[r.code];
        for (const k of TEXT_KEYS) expect(texts?.[k], `${lang} ${r.code}.${k}`).toBeTruthy();
      }
    }
    for (const code of Object.values(REASON_FOR_SOURCE)) expect(purchaseReasonOf(code)).toBeDefined();
    for (const lang of ['en', 'vi'] as const) {
      for (const c of WHY_NEW_OPTIONS) expect(translations[lang].purchaseReason.whyNew[c]).toBeTruthy();
    }
  });

  it('blocks a missing or unknown reason', () => {
    expect(justificationIssues({}).map((i) => [i.level, i.key])).toEqual([['BLOCK', 'purchaseReason.issue.required']]);
    expect(justificationIssues({ purchaseReason: 'NOPE' })[0]).toMatchObject({ level: 'BLOCK', vars: { reason: 'NOPE' } });
  });

  it('warns about each part the reason needs and is missing', () => {
    const keys = (o: Parameters<typeof justificationIssues>[0]) => justificationIssues(o).map((i) => i.key);
    expect(keys({ purchaseReason: 'BREAKDOWN', lineRunningStatus: 'NORMAL' })).toEqual([
      'purchaseReason.issue.reference', 'purchaseReason.issue.lineStopped', 'purchaseReason.issue.whyNew',
    ]);
    expect(keys({ purchaseReason: 'BREAKDOWN', lineRunningStatus: 'STALLED', referenceNo: 'BM-1', whyNewNote: 'None in stock' })).toEqual([]);
    expect(keys({ purchaseReason: 'PM_TIME', referenceNo: ' ' })).toEqual(['purchaseReason.issue.reference', 'purchaseReason.issue.qtyBasis']);
    expect(keys({ purchaseReason: 'PM_TIME', referenceNo: 'PM-1', quantityFormula: '8*2' })).toEqual([]);
    expect(justificationIssues({ purchaseReason: 'BREAKDOWN' }).every((i) => i.level === 'WARN')).toBe(true);
  });

  it('describes a requisition justification', () => {
    const t = (key: string) => `<${key}>`;
    expect(justificationTexts({ purchaseReason: 'SAFETY', whyNew: ['NO_STOCK'], whyNewNote: ' urgent ', referenceNo: 'SA-1' }, t)).toEqual({
      reason: '<purchaseReason.reasons.SAFETY.label>',
      whyNew: '<purchaseReason.whyNew.NO_STOCK>, urgent',
      reference: 'SA-1',
    });
    expect(justificationTexts({ purchaseReason: 'OLD' }, t)).toEqual({ reason: 'OLD', whyNew: '', reference: '' });
  });
});
