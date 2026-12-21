import { describe, expect, it } from 'vitest';
import { sampleProcess } from '../components/ebom/register/testData';
import { translator } from '../i18n/translate';
import { ebomSheets } from './ebomExport';
import { readXlsx, unzipFiles, xlsxWorkbookBytes } from './xlsx';

const t = translator('en');
const lists = { categoryName: (id: string) => (id === 'CAT1' ? 'Bearings' : id), partGroupName: () => '' };

describe('ebomExport', () => {
  it('writes Registration, Required types and Parts for the whole process', () => {
    const data = sampleProcess();
    const [reg, req, parts] = ebomSheets(data, data.targets, lists, t);
    expect(reg.name).toBe('Registration');
    expect(reg.rows[0]).toEqual(['Process', 'Level', 'Target', 'EM No', 'Code', 'Substitute codes', 'Qty', 'Models']);
    expect(reg.rows[1]).toEqual(['P1', 'Assembly', 'Press 1 › Feeder › Roller', 'MCH0000001U1A1', 'C1', 'C2', 2, 'M1']);
    expect(req.rows.slice(1)).toEqual([['Bearing', 'Bearings', '', 'Press 1 · L1', 'MCH0000001', 'Missing']]);
    expect(parts.rows.slice(1).map((r) => r[0])).toEqual(['C1', 'C9']);
  });

  it('keeps to the targets of the filter, without the unplaced process codes', () => {
    const data = sampleProcess();
    const line2 = data.targets.filter((x) => x.line_id === 'L2');
    const [reg, req, parts] = ebomSheets(data, line2, lists, t);
    expect(reg.rows.slice(1).map((r) => r[3])).toEqual(['MCH0000002U1A1']);
    expect(req.rows).toHaveLength(1);
    expect(parts.rows.slice(1).map((r) => r[0])).toEqual(['C1']);
  });

  it('writes several sheets into one workbook', async () => {
    const bytes = await xlsxWorkbookBytes([{ name: 'One', rows: [['A'], ['1']] }, { name: 'Two', rows: [['B'], ['2']] }]);
    const files = await unzipFiles(bytes);
    expect(files.has('xl/worksheets/sheet2.xml')).toBe(true);
    const workbook = new TextDecoder().decode(files.get('xl/workbook.xml'));
    expect(workbook).toContain('<sheet name="Two" sheetId="2" r:id="rId2"/>');
    expect(await readXlsx(bytes)).toEqual([['A'], ['1']]);
  });
});
