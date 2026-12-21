import { describe, expect, it } from 'vitest';
import { EMPTY_DRAFT, addCodes, addRows, draftChanges, draftCount, putRow, shownRows, toggleCodeDelete, toggleDelete } from './registerDraft';
import { info, sampleProcess } from './testData';

const A1 = 'MCH0000001U1A1';
const A2 = 'MCH0000001U1A2';
const infos = new Map(sampleProcess().items.map((i) => [i.item, i] as const));

describe('registerDraft', () => {
  it('drops a change that brings a row back to what is stored', () => {
    const data = sampleProcess();
    const changed = putRow(EMPTY_DRAFT, data, { target_code: A1, item: 'C1', qty: 5, note: '' });
    expect(draftCount(changed)).toBe(1);
    expect(draftCount(putRow(changed, data, { target_code: A1, item: 'C1', qty: 2, note: '' }))).toBe(0);
  });

  it('marks a stored row deleted and restores it; a drafted row just goes', () => {
    const data = sampleProcess();
    const deleted = toggleDelete(EMPTY_DRAFT, data, A1, 'C1');
    expect(shownRows(data, deleted).find((r) => r.target_code === A1)?.state).toBe('deleted');
    expect(draftCount(toggleDelete(deleted, data, A1, 'C1'))).toBe(0);
    const added = putRow(EMPTY_DRAFT, data, { target_code: A2, item: 'C9', qty: 1, note: '' });
    expect(draftCount(toggleDelete(added, data, A2, 'C9'))).toBe(0);
  });

  it('puts a substitute code into the row of its group instead of a second row', () => {
    const data = sampleProcess();
    const { draft, merged } = addRows(EMPTY_DRAFT, data, { targets: [A1, A2], items: ['C2'], qty: 3, infos });
    expect(merged).toEqual([{ target: A1, item: 'C2' }]);
    expect([...draft.rows.keys()]).toEqual([`${A2}|C2`]);
  });

  it('adds process codes once and takes back a drafted one', () => {
    const data = sampleProcess();
    const added = addCodes(EMPTY_DRAFT, data, ['C9', 'C5']);
    expect([...added.codes.keys()]).toEqual(['C5']);
    expect(draftCount(toggleCodeDelete(added, data, 'C5'))).toBe(0);
    expect([...toggleCodeDelete(EMPTY_DRAFT, data, 'C9').codeDeletes]).toEqual(['C9']);
  });

  it('sends each changed row with the time it was read', () => {
    const data = sampleProcess();
    let draft = putRow(EMPTY_DRAFT, data, { target_code: A1, item: 'C1', qty: 4, note: '' });
    draft = putRow(draft, data, { target_code: A2, item: 'C9', qty: 1, note: '' });
    draft = toggleDelete(draft, data, 'MCH0000002U1A1', 'C1');
    const changes = draftChanges(draft, { ...data, items: [...data.items, info('C5')] });
    expect(changes.rows).toEqual([
      { target_code: A1, item: 'C1', qty: 4, note: '', updated_at: 't1' },
      { target_code: A2, item: 'C9', qty: 1, note: '', updated_at: null },
    ]);
    expect(changes.row_deletes).toEqual([{ target_code: 'MCH0000002U1A1', item: 'C1' }]);
  });
});
