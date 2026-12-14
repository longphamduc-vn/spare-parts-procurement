import { describe, expect, it } from 'vitest';
import { translator } from '../../../i18n/translate';
import { ORG_TEMPLATE, issueText, orgErrorRows, parseOrgPaste } from './orgImportFormat';

const t = translator('en');

describe('parseOrgPaste', () => {
  it('reads the template, a header row first', () => {
    const paste = parseOrgPaste(ORG_TEMPLATE.map((r) => r.join('\t')).join('\n'));
    expect(paste.rows).toHaveLength(3);
    expect(paste.rows[2]).toEqual({ department: 'Division of Business Support', team: 'Purchase Team', part: '', unit: '', process: '', budget_team: '' });
    expect(paste.table[0][0]).toBe('Department');
  });

  it('places columns by their titles, in any order', () => {
    const paste = parseOrgPaste('Team\tBudget_Team\tDepartment\nTeam A\tBudget A\tDept A');
    expect(paste.rows).toEqual([{ department: 'Dept A', team: 'Team A', part: '', unit: '', process: '', budget_team: 'Budget A' }]);
  });

  it('without titles, takes the template order and adds the titles to the table', () => {
    const paste = parseOrgPaste('Dept A\tTeam A\tPart A\tUnit A\tBD\tBudget A');
    expect(paste.rows[0]).toEqual({ department: 'Dept A', team: 'Team A', part: 'Part A', unit: 'Unit A', process: 'BD', budget_team: 'Budget A' });
    expect(paste.table[0]).toEqual(['Department', 'Team', 'Part', 'Unit', 'Process', 'Budget Team']);
  });

  it('keeps inner spaces: EMS names are matched exactly', () => {
    expect(parseOrgPaste('Dept  A\tTeam   A').rows[0].team).toBe('Team   A');
  });

  it('reads nothing from an empty paste', () => {
    expect(parseOrgPaste('  ')).toEqual({ table: [], rows: [] });
  });
});

describe('issues', () => {
  it('translates a known code with its column, and keeps the server text for a new one', () => {
    expect(issueText(t, { code: 'NOT_IN_EMS', field: 'unit', message: 'x' })).toBe('Unit: Not in the EMS department list (exact name)');
    expect(issueText(t, { code: 'SOMETHING_NEW' as 'NOT_IN_EMS', field: null, message: 'Server text' })).toBe('Server text');
  });

  it('downloads the rows with errors under the header, row n of the report being line n of the paste', () => {
    const paste = parseOrgPaste('Department\tTeam\nD\tGood\nD\tBad');
    const table = orgErrorRows(paste, [
      { row: 1, errors: [], warnings: [{ code: 'DEPARTMENT_SKIPPED', field: 'department', message: '' }] },
      { row: 2, errors: [{ code: 'NOT_IN_EMS', field: 'team', message: '' }], warnings: [] },
    ], t);
    expect(table).toEqual([
      ['Department', 'Team', 'errors'],
      ['D', 'Bad', 'Team: Not in the EMS department list (exact name)'],
    ]);
  });
});
