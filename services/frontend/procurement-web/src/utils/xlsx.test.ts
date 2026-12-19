import { describe, expect, it } from 'vitest';
import { columnName, readXlsx, unzipFiles, xlsxBytes, zipFiles } from './xlsx';

describe('xlsx', () => {
  it('names columns like Excel', () => {
    expect([0, 25, 26, 27, 701, 702].map(columnName)).toEqual(['A', 'Z', 'AA', 'AB', 'ZZ', 'AAA']);
  });

  it('reads back what it writes: text, numbers, empty cells, XML characters', async () => {
    const rows = [
      ['Q-Code', 'Min stock', 'Note', 'Owner ID'],
      ['QCAC06726', 10, 'a < b & "c"', '007'],
      ['QCAD08935', '2.5', undefined, '1234567890123456789'],
    ];
    const bytes = await xlsxBytes(rows, 'Rules');
    expect(await readXlsx(bytes)).toEqual([
      ['Q-Code', 'Min stock', 'Note', 'Owner ID'],
      ['QCAC06726', '10', 'a < b & "c"', '007'],
      ['QCAD08935', '2.5', '', '1234567890123456789'],
    ]);
  });

  it('reads a workbook as Excel saves it: shared strings, dates, a sparse row', async () => {
    const enc = new TextEncoder();
    const ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
    const files = {
      'xl/workbook.xml': `<workbook ${ns} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Data" sheetId="1" r:id="rId7"/></sheets></workbook>`,
      'xl/_rels/workbook.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId7" Target="worksheets/data.xml"/></Relationships>',
      'xl/sharedStrings.xml': `<sst ${ns}><si><t>Q-Code</t></si><si><t>Last ordered</t></si><si><r><t>QCA</t></r><r><t>C1</t></r></si></sst>`,
      'xl/styles.xml': `<styleSheet ${ns}><numFmts><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="14"/></cellXfs></styleSheet>`,
      'xl/worksheets/data.xml': `<worksheet ${ns}><sheetData>
        <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>
        <row r="3"><c r="A3" t="s"><v>2</v></c><c r="B3" s="1"><v>46327</v></c><c r="D3"><v>0.30000000000000004</v></c></row>
        <row r="4"><c r="B4" s="2"><v>46328</v></c></row>
      </sheetData></worksheet>`,
    };
    const bytes = await zipFiles(Object.entries(files).map(([name, xml]) => ({ name, data: enc.encode(xml) })));
    expect(await readXlsx(bytes)).toEqual([
      ['Q-Code', 'Last ordered', '', ''],
      ['QCAC1', '2026-11-01', '', '0.3'],
      ['', '2026-11-02', '', ''],
    ]);
  });

  it('formats the sheet: bold filled header, frozen first row, filter, widths, numbers as numbers', async () => {
    const files = await unzipFiles(await xlsxBytes([['Code', 'Qty'], ['QCAC06726', '5']]));
    const sheet = new TextDecoder().decode(files.get('xl/worksheets/sheet1.xml'));
    expect(sheet).toContain('<c r="A1" s="1" t="inlineStr">');
    expect(sheet).toContain('<c r="B2"><v>5</v></c>');
    expect(sheet).toContain('state="frozen"');
    expect(sheet).toContain('<autoFilter ref="A1:B2"/>');
    expect(sheet).toContain('<col min="1" max="1" width="12" customWidth="1"/>');
    expect(new TextDecoder().decode(files.get('xl/styles.xml'))).toContain('<b/>');
  });

  it('adds an instruction row, dropdowns, locked and required columns', async () => {
    const rows = [['Code', 'Mode', 'Info'], ['QCAC06726', 'OWN', 'Hose']];
    const options = { notice: 'Fill in…', lists: { 1: ['OWN', 'POOLED'] }, readOnly: [2], required: [0] };
    const files = await unzipFiles(await xlsxBytes(rows, 'Rules', options));
    const sheet = new TextDecoder().decode(files.get('xl/worksheets/sheet1.xml'));
    expect(sheet).toContain('<mergeCell ref="A1:C1"/>');
    expect(sheet).toContain('<c r="A2" s="2" t="inlineStr">');
    expect(sheet).toContain('<autoFilter ref="A2:C3"/>');
    expect(sheet).toContain('topLeftCell="A3"');
    expect(sheet).toContain('sqref="B3:B2002"><formula1>"OWN,POOLED"</formula1>');
    expect(sheet).toContain('<sheetProtection sheet="1"');
    expect(sheet).toContain('<c r="C3" s="4" t="inlineStr">');
    expect(sheet).toContain('<col min="1" max="1" width="12" customWidth="1" style="3"/>');
    // The instruction row is read back too: an import finds the header below it.
    expect(await readXlsx(await xlsxBytes(rows, 'Rules', options))).toEqual([['Fill in…', '', ''], ...rows]);
  });

  it('refuses a file that is not a workbook', async () => {
    await expect(readXlsx(new TextEncoder().encode('qcode,min\nA,1'))).rejects.toThrow(/xlsx/);
  });

  it('merges hints with lists, guards >255-char inline lists, and formats textCols as @', async () => {
    const longList = Array.from({ length: 60 }, (_, i) => `TEAM-${i}`);
    const rows = [['Code', 'Mode', 'LongTeam'], ['00123', 'OWN', 'TEAM-0']];
    const files = await unzipFiles(
      await xlsxBytes(rows, 'Data', {
        lists: { 1: ['OWN', 'POOLED'], 2: longList },
        hints: { 0: 'Keep leading zeros', 1: 'Pick OWN or POOLED' },
        textCols: [0],
      }),
    );
    const sheet = new TextDecoder().decode(files.get('xl/worksheets/sheet1.xml'));
    expect(sheet).toContain('prompt="Keep leading zeros"');
    expect(sheet).toContain('prompt="Pick OWN or POOLED"');
    expect(sheet).toContain('<formula1>"OWN,POOLED"</formula1>');
    // Inline list exceeding Excel's 255-char limit is skipped instead of corrupting the file.
    expect(sheet).not.toContain('TEAM-59');
    // textCols forces inline string (never numeric) and text style s="6" (numFmtId="49").
    expect(sheet).toContain('<c r="A2" s="6" t="inlineStr">');
    expect(new TextDecoder().decode(files.get('xl/styles.xml'))).toContain('numFmtId="49"');
  });

  it('sizes the notice row dynamically based on line count', async () => {
    const shortFiles = await unzipFiles(await xlsxBytes([['A'], ['1']], 'S', { notice: 'Short hint' }));
    const longFiles = await unzipFiles(await xlsxBytes([['A'], ['1']], 'S', { notice: 'L1\nL2\nL3\nL4\nL5\nL6' }));
    const shortXml = new TextDecoder().decode(shortFiles.get('xl/worksheets/sheet1.xml'));
    const longXml = new TextDecoder().decode(longFiles.get('xl/worksheets/sheet1.xml'));
    expect(shortXml).toContain('<row r="1" ht="30" customHeight="1">');
    expect(longXml).toContain('<row r="1" ht="108" customHeight="1">');
  });

  it('renders a per-column hint row directly above the header when columnHints is enabled', async () => {
    const rows = [['Code', 'Qty'], ['QC01', '5']];
    const files = await unzipFiles(
      await xlsxBytes(rows, 'Items', {
        required: [0],
        hints: { 0: 'Unique item code', 1: 'Positive integer' },
        columnHints: true,
      }),
    );
    const sheet = new TextDecoder().decode(files.get('xl/worksheets/sheet1.xml'));
    expect(sheet).toContain('<c r="A1" s="8" t="inlineStr"><is><t xml:space="preserve">Unique item code</t></is></c>');
    expect(sheet).toContain('<c r="B1" s="8" t="inlineStr"><is><t xml:space="preserve">Positive integer</t></is></c>');
    expect(sheet).toContain('<c r="A2" s="2" t="inlineStr">');
    expect(sheet).toContain('<autoFilter ref="A2:B3"/>');
    expect(sheet).toContain('topLeftCell="A3"');
    expect(await readXlsx(await xlsxBytes(rows, 'Items', { hints: { 0: 'Unique item code', 1: 'Positive integer' }, columnHints: true }))).toEqual([
      ['Unique item code', 'Positive integer'],
      ...rows,
    ]);
  });
});
