import { describe, expect, it } from 'vitest';
import { translator } from '../../../i18n/translate';
import type { SubstituteAnswer } from '../../../services/assistantApi';
import { needsRegistering, substituteExcelRows } from './substituteExcel';

const t = translator('en');
const part = { item_code: 'QC-S0001', description: 'Conveyor Roller', maker: 'MAKER-01', model: 'NV-01' };
const answer = (over: Partial<SubstituteAnswer> = {}): SubstituteAnswer => ({
  item_code: 'QC-S0001',
  candidates: [],
  sourced: true,
  description_only: false,
  links: ['https://example.com/a', 'https://example.com/b'],
  ...over,
});
const candidate = { maker: 'MAKER-01', model: 'NV-02', kind: 'successor' as const, confidence: 'high' as const, reason: 'Đời mới', codes: [], search_error: '' };

describe('substituteExcelRows', () => {
  it('writes the part, the model, its kind, the sources and the confidence', () => {
    const rows = substituteExcelRows(t, [{ part, answer: answer(), candidate }]);
    expect(rows[0]).toEqual([
      'Original Q-Code', 'Original description', 'Original maker', 'Old model', 'Substitute maker',
      'Substitute model', 'Kind', 'AI reason', 'Sources', 'Confidence',
    ]);
    expect(rows[1]).toEqual([
      'QC-S0001', 'Conveyor Roller', 'MAKER-01', 'NV-01', 'MAKER-01', 'NV-02', 'Successor', 'Đời mới',
      'https://example.com/a\nhttps://example.com/b', 'AI sure: high',
    ]);
  });

  it('writes the AI level of each model, low for a code without a model', () => {
    const medium = substituteExcelRows(t, [{ part, answer: answer({ sourced: false, links: [] }), candidate: { ...candidate, confidence: 'medium' } }]);
    expect(medium[1][9]).toBe('AI sure: medium');
    const low = substituteExcelRows(t, [{ part, answer: answer({ description_only: true }), candidate }]);
    expect(low[1][9]).toBe('Low confidence: the code has no model');
  });
});

describe('needsRegistering', () => {
  it('is a model EMS answered for without a code', () => {
    expect(needsRegistering(candidate)).toBe(true);
    expect(needsRegistering({ ...candidate, codes: [{ item: 'QC-S0100', description: '', maker: '', model: 'NV-02' }] })).toBe(false);
    expect(needsRegistering({ ...candidate, search_error: 'down' })).toBe(false);
  });
});
