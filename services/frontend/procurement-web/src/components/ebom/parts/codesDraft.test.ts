import { describe, expect, it } from 'vitest';
import type { PartCode, PartGroup } from '../../../types/ebom';
import { info } from '../register/testData';
import { EMPTY_CODES_DRAFT, codesChanges, draftCount, matchesChip, modelsOnNoLine, setGroup, setModels } from './codesDraft';

const code = (item: string, extra: Partial<PartCode> = {}): PartCode => ({ ...info(item), targets: 0, processes: [], process_code: false, part_updated_at: null, ...extra });
const group: PartGroup = { id: 7, name: 'Belts', category: '', note: '', codes: [], targets: 0, required_types: 0, updated_at: '', updated_by: '' };

describe('codesDraft', () => {
  it('forgets a group or models set back to what is stored (names case-blind)', () => {
    let d = setGroup(EMPTY_CODES_DRAFT, 'Belts', 'C1', 'belts');
    d = setModels(d, ['M1', 'M2'], 'C1', ['M2', 'M1']);
    expect(draftCount(d)).toBe(0);
  });

  it('creates a new group in the same save and drops a code from its group', () => {
    const codes = [code('C1', { part_group_id: 7, part_updated_at: 't1' }), code('C2', { models: ['M1'] })];
    let d = setGroup(EMPTY_CODES_DRAFT, 'Belts', 'C1', '');
    d = setGroup(d, '', 'C2', 'Rollers');
    d = setModels(d, ['M1'], 'C2', ['M3']);
    const changes = codesChanges(d, codes, [group]);
    expect(changes.part_groups).toEqual([{ id: null, name: 'Rollers', note: '', updated_at: null }]);
    expect(changes.item_parts).toEqual([{ item: 'C2', group: 'Rollers', updated_at: null }]);
    expect(changes.item_part_deletes).toEqual(['C1']);
    expect(changes.model_adds).toEqual([{ item: 'C2', model_code: 'M3' }]);
    expect(changes.model_removes).toEqual([{ item: 'C2', model_code: 'M1' }]);
  });

  it('warns of models no line makes or keeps', () => {
    const d = setModels(EMPTY_CODES_DRAFT, [], 'C1', ['M1', 'M9']);
    const models = [{ model_code: 'M1', lines: ['L1'], idle_lines: [] }, { model_code: 'M9', lines: [], idle_lines: [] }];
    expect(modelsOnNoLine(d, models as never)).toEqual(['M9']);
  });

  it('filters stopped codes', () => {
    expect(matchesChip(code('C1', { stop_po: true }), '', 'stopped')).toBe(true);
    expect(matchesChip(code('C1'), '', 'stopped')).toBe(false);
  });
});
