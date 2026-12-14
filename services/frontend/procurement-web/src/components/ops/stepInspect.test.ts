import { describe, expect, it } from 'vitest';
import { stepLogsOf, tabularOf, toTsv } from './stepInspect';

describe('stepLogsOf', () => {
  it('keeps the lines from START to DONE with the params', () => {
    const logs = [
      'other line',
      '[STEP: START] id=save_rows type=db_upsert with_params={"table": "items"}',
      'writing 3 rows',
      '[STEP: DONE] id=save_rows',
      'after',
    ].join('\n');
    const res = stepLogsOf(logs, 'save_rows');
    expect(res.stepLogs).toHaveLength(3);
    expect(res.stepParams).toEqual({ table: 'items' });
    expect(res.stepType).toBe('db_upsert');
  });

  it('falls back to lines naming the step and guesses the type from its id', () => {
    const res = stepLogsOf('[JOIN] join_rows matched', 'join_rows');
    expect(res.stepLogs).toEqual(['[JOIN] join_rows matched']);
    expect(res.stepType).toBe('join');
  });
});

describe('tabularOf', () => {
  it('unwraps single-key wrappers to a list of rows', () => {
    const t = tabularOf({ data: { items: [{ a: 1 }, { b: 2 }] } });
    expect(t?.columns).toEqual(['a', 'b']);
    expect(t?.rows).toHaveLength(2);
  });

  it('shows an object without a list as parameter / value rows', () => {
    const t = tabularOf({ total: 3, ok: true });
    expect(t?.isSingleObj).toBe(true);
    expect(t?.rows).toEqual([{ parameter: 'total', value: '3' }, { parameter: 'ok', value: 'true' }]);
  });

  it('quotes cells with tabs or quotes in TSV', () => {
    const tsv = toTsv({ columns: ['a'], rows: [{ a: 'x\ty' }, { a: 'say "hi"' }], isSingleObj: false });
    expect(tsv).toBe('a\n"x\ty"\n"say ""hi"""');
  });
});
