import { describe, expect, it } from 'vitest';
import { correctionsOf, exportRows, parseImport } from './poExcel';
import type { EmsPoLine } from '../../services/emsPoApi';

describe('poExcel', () => {
  it('reads WO No and the correction columns present, in any order and case', () => {
    const parsed = parseImport([
      ['Status', 'em no', 'WO No', 'Budget team'],
      ['Ordered', 'EM-2', 'WO-1', 'Team B'],
      ['', '', '', ''],
      ['Ordered', '', 'WO-2', ''],
    ]);
    expect(parsed.headerOk).toBe(true);
    expect(parsed.fields).toEqual(['budget_dept', 'em_no']);
    expect(parsed.rows.map((r) => r.line)).toEqual([2, 4]);
    expect(correctionsOf(parsed.rows)).toEqual({
      items: [
        { wo_no: 'WO-1', field: 'budget_dept', value: 'Team B' },
        { wo_no: 'WO-1', field: 'em_no', value: 'EM-2' },
        // An empty cell gives the EMS value back.
        { wo_no: 'WO-2', field: 'budget_dept', value: '' },
        { wo_no: 'WO-2', field: 'em_no', value: '' },
      ],
      lines: [2, 2, 4, 4],
    });
  });

  it('flags rows without WO No, repeated WO No and long values, and sends none of them', () => {
    const parsed = parseImport([['WO No', 'Requestor'], ['', 'A'], ['WO-1', 'B'], ['WO-1', 'C'], ['WO-3', 'x'.repeat(201)]]);
    expect(parsed.rows.map((r) => r.problem)).toEqual(['noWo', null, 'duplicateWo', 'tooLong']);
    expect(correctionsOf(parsed.rows).items).toEqual([{ wo_no: 'WO-1', field: 'requestor_name', value: 'B' }]);
  });

  it('refuses a header without WO No or without a correction column', () => {
    expect(parseImport([['Budget team'], ['A']]).headerOk).toBe(false);
    expect(parseImport([['WO No', 'Status'], ['WO-1', 'Ordered']]).headerOk).toBe(false);
  });

  it('exports a file the import reads back', () => {
    const line = { wo_no: 'WO-1', budget_dept: 'Team A', budget_dept_code: 'TA', em_no: 'EM-1', requestor_name: 'R', requestor_dept: 'D',
      status: 'ORDERED', is_emergency: true, ignored: false,
      ems_values: { budget_dept: 'Team X', budget_dept_code: 'TX', em_no: 'EM-1', requestor_name: 'R', requestor_dept: 'D' } } as EmsPoLine;
    const rows = exportRows([line]).map((r) => r.map((c) => (c == null ? '' : String(c))));
    const parsed = parseImport(rows);
    expect(parsed.fields).toHaveLength(5);
    expect(parsed.rows[0]).toMatchObject({ woNo: 'WO-1', values: { budget_dept: 'Team A', em_no: 'EM-1' }, problem: null });
    expect(rows[1]).toContain('Ordered');
    // The EMS value sits beside the corrected one and is not read back.
    expect(rows[1][rows[0].indexOf('EMS Budget team')]).toBe('Team X');
  });
});
