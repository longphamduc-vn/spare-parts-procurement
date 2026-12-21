/**
 * Minimal .xlsx (Office Open XML) writer and reader without a library: a zip of a few XML files.
 * Writes one sheet with a bold, filled, frozen header row, a filter, column widths and real numbers.
 * Reads the first sheet of any workbook Excel saves (shared or inline strings, numbers, dates).
 * Compression uses the browser's CompressionStream / DecompressionStream ('deflate-raw').
 */

export type XlsxCell = string | number | undefined | null;

/** Header fill, ARGB: slate-200 of the app palette. */
const HEADER_FILL_ARGB = 'FFE2E8F0';
/** Header of a required column (amber), locked information columns (slate-100), the notice row (yellow). */
const REQUIRED_FILL_ARGB = 'FFFDE68A';
const LOCKED_FILL_ARGB = 'FFF1F5F9';
const NOTICE_FILL_ARGB = 'FFFEF9C3';
const MIN_WIDTH = 8;
const MAX_WIDTH = 60;
/** Numbers Excel keeps exactly; longer digit strings (IDs) stay text. */
const MAX_NUMBER_DIGITS = 15;
const NUMBER_TEXT = /^-?(0|[1-9]\d*)(\.\d+)?$/;
const MS_PER_DAY = 86_400_000;
/** Excel's day 0 (with its 1900 leap-year bug folded in). */
const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30);

// ---------------------------------------------------------------- zip

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function pipe(data: Uint8Array, transform: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const source = new ReadableStream<BufferSource>({
    start(controller) {
      // A copy on its own ArrayBuffer: a view of a SharedArrayBuffer is not a BufferSource.
      controller.enqueue(new Uint8Array(data));
      controller.close();
    },
  });
  const reader = source.pipeThrough(transform).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

const canCompress = () => typeof CompressionStream !== 'undefined';

/** Zip the files (deflated when the browser can). Exported for tests that build a workbook by hand. */
export async function zipFiles(files: { name: string; data: Uint8Array }[]): Promise<Uint8Array<ArrayBuffer>> {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const deflate = canCompress();
    const body = deflate ? await pipe(f.data, new CompressionStream('deflate-raw')) : f.data;
    const crc = crc32(f.data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(8, deflate ? 8 : 0, true);
    local.setUint16(12, 0x21, true); // 1980-01-01
    local.setUint32(14, crc, true);
    local.setUint32(18, body.length, true);
    local.setUint32(22, f.data.length, true);
    local.setUint16(26, name.length, true);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    entry.setUint16(6, 20, true);
    entry.setUint16(10, deflate ? 8 : 0, true);
    entry.setUint16(14, 0x21, true);
    entry.setUint32(16, crc, true);
    entry.setUint32(20, body.length, true);
    entry.setUint32(24, f.data.length, true);
    entry.setUint16(28, name.length, true);
    entry.setUint32(42, offset, true);
    parts.push(new Uint8Array(local.buffer), name, body);
    central.push(new Uint8Array(entry.buffer), name);
    offset += 30 + name.length + body.length;
  }
  const centralSize = central.reduce((n, p) => n + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of all) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** The files of a zip by name (stored or deflated). */
export async function unzipFiles(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Not an Excel (.xlsx) file');
  const count = view.getUint16(eocd + 10, true);
  let at = view.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const files = new Map<string, Uint8Array>();
  for (let i = 0; i < count; i++) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error('Damaged .xlsx file');
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLen = view.getUint16(at + 28, true);
    const extraLen = view.getUint16(at + 30, true);
    const commentLen = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = dec.decode(bytes.subarray(at + 46, at + 46 + nameLen));
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const body = bytes.subarray(start, start + size);
    if (method === 0) files.set(name, body);
    else if (method === 8) files.set(name, await pipe(body, new DecompressionStream('deflate-raw')));
    at += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

// ---------------------------------------------------------------- write

const escapeXml = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    // Control characters other than tab and new lines are not allowed in XML.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

/** A, B, …, Z, AA, … for a 0-based column. */
export function columnName(index: number): string {
  let s = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

const isNumberCell = (v: XlsxCell): v is number | string =>
  typeof v === 'number' ? Number.isFinite(v) : typeof v === 'string' && NUMBER_TEXT.test(v) && v.replace(/\D/g, '').length <= MAX_NUMBER_DIGITS;

/** What a sheet can add on top of plain rows: an instruction row, dropdown, hints, locked, required and text columns. */
export interface XlsxSheetOptions {
  /** Instruction text in a merged first row; the header row moves to row 2. */
  notice?: string;
  /** Columns (0-based) whose cells are picked from a list. */
  lists?: Readonly<Record<number, readonly string[]>>;
  /** Columns (0-based) that show an Excel Input Message tooltip when selected (up to 255 chars). */
  hints?: Readonly<Record<number, string>>;
  /** When true, renders a yellow per-column guidance row directly above the header using `hints`. */
  columnHints?: boolean;
  /** Columns that only show information: greyed and locked (the sheet is protected, without a password). */
  readOnly?: readonly number[];
  /** Columns that must not be left empty: their header is highlighted. */
  required?: readonly number[];
  /** Columns (0-based) forced to Text format ('@') so Excel keeps leading zeros. */
  textCols?: readonly number[];
}

// Cell styles (see STYLES_XML): header, header of a required column, editable body, locked body, notice, text body, unlocked text body, per-column hint.
const STYLE = { header: 1, headerRequired: 2, editable: 3, locked: 4, notice: 5, text: 6, editableText: 7, hint: 8 } as const;
/** Rows a dropdown / hint reaches below the header, so a user can add rows. */
const LIST_ROWS = 2000;
/** Excel's hard limit for inline dataValidation list formulas and input prompt text. */
const MAX_EXCEL_VALIDATION_LEN = 255;

function noticeHeight(text: string, totalColsWidth: number): number {
  const charsPerLine = Math.max(60, Math.floor(totalColsWidth * 0.92));
  const lines = text.split(/\r?\n/).reduce((sum, l) => sum + Math.max(1, Math.ceil(l.length / charsPerLine)), 0);
  return Math.max(30, Math.min(144, lines * 16 + 12));
}

function hasColumnHintRow(options: XlsxSheetOptions): boolean {
  return Boolean(options.columnHints && options.hints && Object.values(options.hints).some((v) => v.trim()));
}

function hintRowHeight(hintRow: readonly XlsxCell[], widths: readonly number[]): number {
  let maxLines = 1;
  hintRow.forEach((cell, c) => {
    const text = String(cell ?? '').trim();
    if (!text) return;
    const perLine = Math.max(10, Math.floor((widths[c] ?? MIN_WIDTH) * 1.15));
    const lines = text.split(/\r?\n/).reduce((sum, l) => sum + Math.max(1, Math.ceil(l.length / perLine)), 0);
    if (lines > maxLines) maxLines = lines;
  });
  return Math.max(28, Math.min(96, maxLines * 13 + 8));
}

function sheetXml(rows: readonly (readonly XlsxCell[])[], options: XlsxSheetOptions = {}): string {
  const noticeCount = options.notice ? 1 : 0;
  const hintCount = hasColumnHintRow(options) ? 1 : 0;
  const header = noticeCount + hintCount;
  const width = Math.max(1, ...rows.map((r) => r.length));
  const readOnly = new Set(options.readOnly);
  const required = new Set(options.required);
  const textCols = new Set(options.textCols);
  const protect = readOnly.size > 0;
  // Bold header cells also hold the AutoFilter button (~3-4 chars wide), so give the header row extra padding.
  // When a per-column hint row is shown, ensure narrow columns are at least 14 chars wide so hints read nicely.
  const widths = Array.from({ length: width }, (_, c) =>
    Math.min(
      MAX_WIDTH,
      Math.max(
        hintCount ? 14 : MIN_WIDTH,
        ...rows.slice(header).map((r, idx) => String(r[c] ?? '').length + (idx === 0 ? 6 : 3)),
      ),
    ),
  );
  const totalColsWidth = widths.reduce((sum, w) => sum + w, 0);
  const bodyStyle = (c: number) =>
    readOnly.has(c)
      ? STYLE.locked
      : protect
        ? textCols.has(c) ? STYLE.editableText : STYLE.editable
        : textCols.has(c) ? STYLE.text : 0;
  const cols = widths
    .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"${bodyStyle(i) ? ` style="${bodyStyle(i)}"` : ''}/>`)
    .join('');
  const body = rows
    .map((row, r) => {
      const isNotice = r < noticeCount;
      const isHint = r >= noticeCount && r < header;
      const cells = row
        .map((v, c) => {
          const ref = `${columnName(c)}${r + 1}`;
          const style = isNotice
            ? STYLE.notice
            : isHint
              ? STYLE.hint
              : r === header
                ? (required.has(c) ? STYLE.headerRequired : STYLE.header)
                : bodyStyle(c);
          const s = style ? ` s="${style}"` : '';
          if (v === undefined || v === null || v === '') return (r > header || isHint) && style ? `<c r="${ref}"${s}/>` : '';
          if (r > header && !textCols.has(c) && isNumberCell(v)) return `<c r="${ref}"${s}><v>${Number(v)}</v></c>`;
          return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${escapeXml(String(v))}</t></is></c>`;
        })
        .join('');
      const height = isNotice && options.notice
        ? ` ht="${noticeHeight(options.notice, totalColsWidth)}" customHeight="1"`
        : isHint
          ? ` ht="${hintRowHeight(row, widths)}" customHeight="1"`
          : r === header
            ? ' ht="22" customHeight="1"'
            : '';
      return `<row r="${r + 1}"${height}>${cells}</row>`;
    })
    .join('');
  const pane =
    rows.length > header + 1
      ? `<pane ySplit="${header + 1}" topLeftCell="A${header + 2}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft"/>`
      : '';
  const filter = rows.length > header + 1 ? `<autoFilter ref="A${header + 1}:${columnName(width - 1)}${rows.length}"/>` : '';
  const protection = protect
    ? '<sheetProtection sheet="1" objects="1" scenarios="1" formatColumns="0" formatRows="0" sort="0" autoFilter="0"/>'
    : '';
  const merge = options.notice ? `<mergeCells count="1"><mergeCell ref="A1:${columnName(width - 1)}1"/></mergeCells>` : '';
  const headerRow = rows[header] ?? [];
  const validationCols = new Set<number>([
    ...Object.keys(options.lists ?? {}).map(Number),
    ...Object.keys(options.hints ?? {}).map(Number),
  ]);
  const validationXml = [...validationCols]
    .sort((a, b) => a - b)
    .flatMap((col) => {
      const rawList = options.lists?.[col] ?? [];
      const joinedList = rawList.join(',');
      const hasList = rawList.length > 0 && joinedList.length <= MAX_EXCEL_VALIDATION_LEN;
      const rawHint = (options.hints?.[col] ?? '').trim();
      const hint = rawHint.length > MAX_EXCEL_VALIDATION_LEN ? `${rawHint.slice(0, MAX_EXCEL_VALIDATION_LEN - 1)}…` : rawHint;
      const hasHint = hint.length > 0;
      if (!hasList && !hasHint) return [];
      const sqref = `${columnName(col)}${header + 2}:${columnName(col)}${header + 1 + LIST_ROWS}`;
      const colTitle = String(headerRow[col] ?? '').trim().slice(0, 32);
      const attrs = [
        hasList ? 'type="list"' : 'type="none"',
        'allowBlank="1"',
        ...(hasList ? ['showErrorMessage="1"'] : []),
        ...(hasHint ? ['showInputMessage="1"', ...(colTitle ? [`promptTitle="${escapeXml(colTitle)}"`] : []), `prompt="${escapeXml(hint)}"`] : []),
        `sqref="${sqref}"`,
      ].join(' ');
      return [`<dataValidation ${attrs}>${hasList ? `<formula1>"${escapeXml(joinedList)}"</formula1>` : ''}</dataValidation>`];
    });
  const validations = validationXml.length ? `<dataValidations count="${validationXml.length}">${validationXml.join('')}</dataValidations>` : '';
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<sheetViews><sheetView workbookViewId="0">${pane}</sheetView></sheetViews>` +
    `<cols>${cols}</cols><sheetData>${body}</sheetData>${protection}${filter}${merge}${validations}</worksheet>`
  );
}

const STYLES_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><i/><sz val="9"/><color rgb="FF334155"/><name val="Calibri"/></font></fonts>' +
  `<fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="${HEADER_FILL_ARGB}"/></patternFill></fill>` +
  `<fill><patternFill patternType="solid"><fgColor rgb="${REQUIRED_FILL_ARGB}"/></patternFill></fill>` +
  `<fill><patternFill patternType="solid"><fgColor rgb="${LOCKED_FILL_ARGB}"/></patternFill></fill>` +
  `<fill><patternFill patternType="solid"><fgColor rgb="${NOTICE_FILL_ARGB}"/></patternFill></fill></fills>` +
  '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>' +
  '<border><left style="thin"><color rgb="FFCBD5E1"/></left><right style="thin"><color rgb="FFCBD5E1"/></right><top style="thin"><color rgb="FFCBD5E1"/></top><bottom style="thin"><color rgb="FFCBD5E1"/></bottom><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="9"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>' +
  '<xf numFmtId="0" fontId="1" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyProtection="1"><protection locked="0"/></xf>' +
  '<xf numFmtId="0" fontId="0" fillId="4" borderId="1" xfId="0" applyFill="1" applyBorder="1"/>' +
  '<xf numFmtId="0" fontId="0" fillId="5" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>' +
  '<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyProtection="1"><protection locked="0"/></xf>' +
  '<xf numFmtId="0" fontId="2" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' +
  '</cellXfs>' +
  '</styleSheet>';

/** One sheet of a workbook: the first row of `rows` is the header. */
export interface XlsxSheet {
  name: string;
  rows: readonly (readonly XlsxCell[])[];
  options?: XlsxSheetOptions;
}

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/** The rows Excel holds for a sheet (notice and hint rows on top) and the row number of its header. */
function layoutSheet(sheet: XlsxSheet): { rows: XlsxCell[][]; headerRow: number; width: number } {
  const options = sheet.options ?? {};
  const width = Math.max(1, ...sheet.rows.map((r) => r.length));
  const hintRow = hasColumnHintRow(options) ? Array.from({ length: width }, (_, c) => options.hints?.[c] ?? '') : null;
  const rows = [...(options.notice ? [[options.notice]] : []), ...(hintRow ? [hintRow] : []), ...sheet.rows.map((r) => [...r])];
  return { rows, headerRow: (options.notice ? 1 : 0) + (hintRow ? 1 : 0) + 1, width };
}

const safeSheetName = (name: string) => escapeXml(name.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31));

function workbookXml(sheets: readonly XlsxSheet[]): string {
  const names = sheets.map((s) => safeSheetName(s.name));
  const filters = sheets.flatMap((s, i) => {
    const { rows, headerRow, width } = layoutSheet(s);
    if (rows.length <= headerRow) return [];
    const range = `'${names[i].replace(/'/g, "''")}'!$A$${headerRow}:$${columnName(width - 1)}$${rows.length}`;
    return [`<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${range}</definedName>`];
  });
  return (
    `${XML_HEAD}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL_NS}">` +
    `<sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>` +
    (filters.length ? `<definedNames>${filters.join('')}</definedNames>` : '') +
    '</workbook>'
  );
}

/** A workbook of several sheets, in order. Strings that are plain numbers become numbers. */
export async function xlsxWorkbookBytes(sheets: readonly XlsxSheet[]): Promise<Uint8Array<ArrayBuffer>> {
  const n = sheets.length;
  const sheetTypes = sheets
    .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
    .join('');
  const sheetRels = sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL_NS}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('');
  const files = [
    {
      name: '[Content_Types].xml',
      xml:
        `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        sheetTypes +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
    },
    {
      name: '_rels/.rels',
      xml:
        `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="${REL_NS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    },
    { name: 'xl/workbook.xml', xml: workbookXml(sheets) },
    {
      name: 'xl/_rels/workbook.xml.rels',
      xml:
        `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `${sheetRels}<Relationship Id="rId${n + 1}" Type="${REL_NS}/styles" Target="styles.xml"/></Relationships>`,
    },
    { name: 'xl/styles.xml', xml: STYLES_XML },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, xml: sheetXml(layoutSheet(s).rows, s.options) })),
  ];
  const enc = new TextEncoder();
  return zipFiles(files.map((f) => ({ name: f.name, data: enc.encode(f.xml) })));
}

/** One-sheet workbook: the first row is the header. Strings that are plain numbers become numbers. */
export function xlsxBytes(rows: readonly (readonly XlsxCell[])[], sheetName = 'Sheet1', options: XlsxSheetOptions = {}): Promise<Uint8Array<ArrayBuffer>> {
  return xlsxWorkbookBytes([{ name: sheetName, rows, options }]);
}

// ---------------------------------------------------------------- read

const parseXml = (bytes: Uint8Array | undefined) => (bytes ? new DOMParser().parseFromString(new TextDecoder().decode(bytes), 'application/xml') : null);
const all = (node: Document | Element, tag: string) => Array.from(node.getElementsByTagNameNS('*', tag));
const textOf = (node: Element) => all(node, 't').map((t) => t.textContent ?? '').join('');

/** Built-in number formats that show a date. */
const DATE_FORMAT_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 30, 36, 45, 46, 47, 50, 57]);

function dateStyles(styles: Document | null): Set<number> {
  const out = new Set<number>();
  if (!styles) return out;
  const custom = new Map(all(styles, 'numFmt').map((f) => [Number(f.getAttribute('numFmtId')), f.getAttribute('formatCode') ?? '']));
  const xfs = all(styles, 'cellXfs')[0];
  if (!xfs) return out;
  Array.from(xfs.children).forEach((xf, i) => {
    const id = Number(xf.getAttribute('numFmtId') ?? 0);
    // A custom format is a date when it has d, m or y outside quoted text and [colour] parts.
    const code = (custom.get(id) ?? '').replace(/"[^"]*"|\[[^\]]*\]/g, '');
    if (DATE_FORMAT_IDS.has(id) || /[dy]/i.test(code)) out.add(i);
  });
  return out;
}

const columnIndex = (ref: string) => {
  let n = 0;
  for (const ch of ref.replace(/\d+$/, '').toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

/** The first sheet as text cells (dates as YYYY-MM-DD), trimmed, empty rows left out. */
export async function readXlsx(data: ArrayBuffer | Uint8Array): Promise<string[][]> {
  const files = await unzipFiles(data instanceof Uint8Array ? data : new Uint8Array(data));
  const workbook = parseXml(files.get('xl/workbook.xml'));
  const rels = parseXml(files.get('xl/_rels/workbook.xml.rels'));
  const firstSheet = workbook && all(workbook, 'sheet')[0];
  const relId = firstSheet?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ?? firstSheet?.getAttribute('r:id');
  const target = rels && all(rels, 'Relationship').find((r) => r.getAttribute('Id') === relId)?.getAttribute('Target');
  const path = target ? (target.startsWith('/') ? target.slice(1) : `xl/${target}`) : 'xl/worksheets/sheet1.xml';
  const sheet = parseXml(files.get(path));
  if (!sheet) throw new Error('No sheet found in the .xlsx file');

  const shared = (() => {
    const doc = parseXml(files.get('xl/sharedStrings.xml'));
    return doc ? all(doc, 'si').map(textOf) : [];
  })();
  const dates = dateStyles(parseXml(files.get('xl/styles.xml')));

  const rows: string[][] = [];
  for (const row of all(sheet, 'row')) {
    const r = Number(row.getAttribute('r') ?? rows.length + 1) - 1;
    const cells: string[] = [];
    all(row, 'c').forEach((c, i) => {
      const ref = c.getAttribute('r');
      const col = ref ? columnIndex(ref) : i;
      const type = c.getAttribute('t');
      const v = all(c, 'v')[0]?.textContent ?? '';
      let value: string;
      if (type === 's') value = shared[Number(v)] ?? '';
      else if (type === 'inlineStr') value = textOf(c);
      else if (type === 'b') value = v === '1' ? 'TRUE' : 'FALSE';
      else if (type === 'str' || type === 'e') value = v;
      else if (v === '') value = '';
      else if (dates.has(Number(c.getAttribute('s') ?? 0))) value = new Date(EXCEL_EPOCH_MS + Math.round(Number(v) * MS_PER_DAY)).toISOString().slice(0, 10);
      else value = String(Number(Number(v).toPrecision(MAX_NUMBER_DIGITS)));
      cells[col] = value.trim();
    });
    rows[r] = Array.from(cells, (x) => x ?? '');
  }
  const width = Math.max(0, ...rows.filter(Boolean).map((r) => r.length));
  return rows.filter((r) => r && r.some((c) => c !== '')).map((r) => [...r, ...Array<string>(width - r.length).fill('')]);
}

function saveBlob(filename: string, bytes: Uint8Array<ArrayBuffer>): void {
  const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/** Save the rows as a formatted .xlsx file in the browser. */
export async function downloadXlsx(filename: string, rows: readonly (readonly XlsxCell[])[], sheetName?: string, options?: XlsxSheetOptions): Promise<void> {
  saveBlob(filename, await xlsxBytes(rows, sheetName, options));
}

/** Save several sheets as one .xlsx file in the browser. */
export async function downloadWorkbook(filename: string, sheets: readonly XlsxSheet[]): Promise<void> {
  saveBlob(filename, await xlsxWorkbookBytes(sheets));
}
