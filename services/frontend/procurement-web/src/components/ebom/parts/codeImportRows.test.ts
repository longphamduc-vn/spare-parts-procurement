import { describe, expect, it } from 'vitest';
import { translator } from '../../../i18n/translate';
import type { EbomItemInfo, PartCode, PartGroup } from '../../../types/ebom';
import { CODE_IMPORT_TEMPLATE, codeImportColumns, codeImportErrorRows, codesOf, exportCodeRows, importLines, previewCodeImport, splitModels, type CodeImportContext } from './codeImportRows';

const info = (item: string, extra: Partial<EbomItemInfo> = {}): EbomItemInfo => ({
  item, known: true, desc: '', catalog_group: 'Q4.Block', maker: '', model: '', stop_po: false, disuse: false,
  onhand: 0, available: 0, part_group_id: null, models: [], substitute_group_id: null, ...extra,
});

const ctx: CodeImportContext = {
  process: 'P1',
  items: new Map([['C1', info('C1')], ['C2', info('C2', { stop_po: true })], ['C3', info('C3')]]),
  unknown: new Set(['C9']),
  models: new Set(['M1', 'M2']),
  held: new Set(['C3']),
  t: translator('en'),
};

const HEADER = ['Qcode', 'Team', 'Process', 'Item Catalog Group', 'Item Description', 'Item Maker', 'Model Production', 'Category (empty: catalog group)', 'Sub category'];
const line = (code: string, cells: Partial<Record<'process' | 'catalog' | 'models' | 'category' | 'group', string>> = {}) =>
  [code, 'Team A', cells.process ?? 'P1', cells.catalog ?? 'Q4.Block', 'Desc', 'Maker', cells.models ?? '', cells.category ?? '', cells.group ?? ''];

describe('codeImport', () => {
  it('finds the columns by their titles, the category title with its hint too', () => {
    const cols = codeImportColumns(HEADER);
    expect(cols).toEqual({ item: 0, process: 2, catalog: 3, models: 6, group: 8, category: 7 });
    expect(codeImportColumns(['Sub category', 'Q-Code']).item).toBe(1);
  });

  it('splits models on commas and semicolons, once each', () => {
    expect(splitModels('M1, M2;M1 ,')).toEqual(['M1', 'M2']);
  });

  it('checks each row: new or already in the process, errors and warnings', () => {
    const table = [HEADER,
      line('c1', { models: 'M1, M2', category: 'Diaphragm', group: 'Lower Diaphragm' }),
      line('C2', { catalog: 'Q4.Other', group: 'Lower Diaphragm' }),
      line('C3'),
      ['', '', '', '', '', '', '', '', ''],
      line('C9', { process: 'P2', models: 'M7' }),
      line('C1', { category: 'Valve' })];
    const rows = previewCodeImport(table, ctx);
    expect(rows.map((r) => [r.line, r.item, r.status])).toEqual([[2, 'C1', 'NEW'], [3, 'C2', 'NEW'], [4, 'C3', 'UPDATE'], [6, 'C9', 'ERROR'], [7, 'C1', 'NEW']]);
    expect(rows[0]).toMatchObject({ group: 'Lower Diaphragm', category: 'Diaphragm', models: ['M1', 'M2'] });
    expect(rows[1].warnings).toEqual(['EMS catalog group: Q4.Block.', 'Stop PO or disuse code.']);
    expect(rows[3].errors).toEqual(['C9 is neither in the catalogue nor in EMS.', 'Line of process P2: pick that process to import it.', 'M7 is not a model of Settings › Models.']);
    expect(rows[4]).toMatchObject({ category: '', warnings: ['Category without a sub category: it is not kept.'] });
    expect(importLines(rows).map((l) => l.item)).toEqual(['C1', 'C2', 'C3', 'C1']);
    expect(codesOf(table)).toEqual(['C1', 'C2', 'C3', 'C9']);
  });

  it('refuses a code given two part groups and a part group given two categories', () => {
    const rows = previewCodeImport([HEADER,
      line('C1', { category: 'Diaphragm', group: 'Lower' }),
      line('C1', { group: 'Upper' }),
      line('C3', { category: 'Valve', group: 'lower' })], ctx);
    expect(rows.map((r) => r.status)).toEqual(['NEW', 'ERROR', 'ERROR']);
    expect(rows[1].errors).toEqual(['The code is given two part groups: Lower and Upper.']);
    expect(rows[2].errors).toEqual(['lower is given two categories: Diaphragm and Valve.']);
    const errors = codeImportErrorRows([HEADER, line('C1'), line('C1'), line('C3')], rows);
    expect(errors.map((r) => r[0])).toEqual(['Qcode', 'C1', 'C3']);
    expect(errors[1][errors[1].length - 1]).toBe('The code is given two part groups: Lower and Upper.');
  });

  it('exports the codes in the template columns, so the file imports again', () => {
    const group: PartGroup = { id: 4, name: 'Lower Diaphragm', category: 'Diaphragm', note: '', codes: [], targets: 0, required_types: 0, updated_at: '', updated_by: '' };
    const code = (item: string, extra: Partial<PartCode>): PartCode => ({ ...info(item), targets: 0, processes: [], process_code: true, part_updated_at: null, ...extra });
    const rows = exportCodeRows('P1', [code('C1', { part_group_id: 4, models: ['M1', 'M2'], desc: 'Pad', maker: 'Maker A' }), code('C2', {})], [group]);
    expect(rows[0]).toEqual([...CODE_IMPORT_TEMPLATE[0]]);
    expect(rows.slice(1)).toEqual([
      ['C1', '', 'P1', 'Q4.Block', 'Pad', 'Maker A', 'M1, M2', 'Diaphragm', 'Lower Diaphragm'],
      ['C2', '', 'P1', 'Q4.Block', '', '', '', '', ''],
    ]);
    expect(previewCodeImport(rows, ctx).map((r) => [r.item, r.group, r.category, r.status])).toEqual([['C1', 'Lower Diaphragm', 'Diaphragm', 'NEW'], ['C2', '', '', 'NEW']]);
  });
});
