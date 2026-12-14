import { describe, expect, it } from 'vitest';
import { fromCell, toCell } from './cells';
import { generalErrors, gridState, storedUid } from './changes';
import type { Draft, GridColumn } from './types';

interface P { code: string; name: string; order: number; lines: string[]; active: boolean }
const OPTS = [{ value: 'L1', label: 'Line #1' }, { value: 'L2', label: 'Line #2' }];
const COLS: GridColumn<P>[] = [
  { key: 'code', title: 'Code', type: 'text', required: true, upper: true, get: (p) => p.code },
  { key: 'name', title: 'Name', type: 'text', required: true, get: (p) => p.name },
  { key: 'order', title: 'Order', type: 'number', apiField: 'sort_order', get: (p) => p.order },
  { key: 'lines', title: 'Lines', type: 'multiselect', options: OPTS, get: (p) => p.lines },
  { key: 'active', title: 'Active', type: 'checkbox', get: (p) => p.active },
];
const draftOf = (p: P): Draft => Object.fromEntries(COLS.map((c) => [c.key, c.get(p)]));
const PA: P = { code: 'PA', name: 'Process A', order: 1, lines: ['L1'], active: true };
const stored = new Map([['PA', draftOf(PA)]]);
const cells = (p: Partial<Record<keyof P, unknown>>) => COLS.map((c) => toCell(c, (p as Draft)[c.key] ?? null));

describe('cells', () => {
  it('cleans up typed and pasted values', () => {
    expect(fromCell(COLS[0], ' pa ')).toBe('PA');
    expect(fromCell(COLS[2], '1,200')).toBe(1200);
    expect(fromCell(COLS[2], 'abc')).toBe('abc');
    expect(fromCell(COLS[3], 'line #2, L1;l1')).toEqual(['L2', 'L1']);
    expect(fromCell(COLS[4], 'x')).toBe(true);
    expect(toCell(COLS[3], ['L1', 'L2'])).toBe('L1;L2');
  });
});

describe('gridState', () => {
  it('finds new, changed and deleted rows; ignores blank rows', () => {
    const s = gridState(COLS, 'code', stored, [
      { uid: storedUid('PA'), cells: cells({ ...PA, name: 'Process A 2' }) },
      { uid: 'n:1', cells: cells({ code: 'pb', name: 'PB', order: 2, lines: [], active: true }) },
      { uid: 'n:2', cells: cells({}) },
    ]);
    expect(s.rows.map((r) => r.status)).toEqual(['changed', 'new']);
    expect(s.changes.upserts.map((u) => [u.key, u.isNew])).toEqual([['PA', false], ['PB', true]]);
    expect(s.errors.size).toBe(0);
    expect(s.dirty).toBe(2);

    const gone = gridState(COLS, 'code', stored, []);
    expect(gone.deletes).toEqual(['PA']);
  });

  it('marks each bad cell', () => {
    const s = gridState(COLS, 'code', stored, [
      { uid: storedUid('PA'), cells: cells({ ...PA, code: 'POX' }) },
      { uid: 'n:1', cells: cells({ code: 'pc', name: '', order: 'x' as unknown as number, lines: ['L9'] }) },
      { uid: 'n:2', cells: cells({ code: 'PC', name: 'Dip' }) },
    ]);
    expect([...s.errors.keys()].sort()).toEqual(['0:code', '1:lines', '1:name', '1:order', '2:code']);
  });

  it('places server errors on cells, or in the message line', () => {
    const s = gridState(COLS, 'code', stored, [{ uid: 'n:1', cells: cells({ code: 'PB', name: 'T', order: 1 }) }], [
      { key: 'PB', field: 'sort_order', message: 'bad order' },
      { key: 'PA', field: null, message: 'in use' },
    ]);
    expect(s.errors.get('0:order')).toBe('bad order');
    expect(generalErrors(s)).toEqual(['PA: in use']);
  });
});
