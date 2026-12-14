import { describe, expect, it } from 'vitest';
import { errorRowsTable } from './importErrors';

describe('errorRowsTable', () => {
  it('keeps the header and only the rows with errors, each with its messages', () => {
    const table = [['qcode', 'team'], ['QA', 'T1'], ['QB'], ['QC', 'T3']];
    const out = errorRowsTable(table, new Map([[3, ['team is empty', 'unknown code']]]));
    expect(out).toEqual([['qcode', 'team', 'errors'], ['QB', '', 'team is empty; unknown code']]);
    expect(errorRowsTable(table, new Map())).toEqual([]);
    expect(errorRowsTable([['qcode', 'errors'], ['QB', 'old']], new Map([[2, ['new']]]))).toEqual([['qcode', 'errors'], ['QB', 'new']]);
    expect(errorRowsTable([['QA', 'QB'], ['QC']], new Map([[2, ['one code']]]), false)).toEqual([
      ['Q-Code 1', 'Q-Code 2', 'errors'],
      ['QC', '', 'one code'],
    ]);
  });
});
