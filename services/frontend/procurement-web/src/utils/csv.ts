/**
 * Minimal delimited-text helpers for Excel interop without extra dependencies.
 * Excel puts tab-separated text on the clipboard; saved files are usually CSV.
 */

/** Pick the delimiter from the first non-empty line: tab, then semicolon, then comma. */
export function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/).find((l) => l.trim() !== '') ?? '';
  if (firstLine.includes('\t')) return '\t';
  if (firstLine.split(';').length > firstLine.split(',').length) return ';';
  return ',';
}

/** Parse delimited text with RFC 4180 quoting. Blank lines are dropped. */
export function parseDelimited(text: string, delimiter = detectDelimiter(text)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, '');

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"' && field === '') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field);
  rows.push(row);

  return rows
    .map((r) => r.map((c) => c.trim()))
    .filter((r) => r.some((c) => c !== ''));
}

function escapeCell(value: string | number | undefined, delimiter = ','): string {
  const s = value === undefined ? '' : String(value);
  return s.includes(delimiter) || /["\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Tab-separated text, as Excel puts a table on the clipboard; `parseDelimited` reads it back. */
export function toTsv(rows: ReadonlyArray<ReadonlyArray<string | number | undefined>>): string {
  return rows.map((r) => r.map((c) => escapeCell(c, '\t')).join('\t')).join('\n');
}

export function toCsv(rows: ReadonlyArray<ReadonlyArray<string | number | undefined>>): string {
  return rows.map((r) => r.map((c) => escapeCell(c)).join(',')).join('\r\n');
}

/** Trigger a browser download. The BOM lets Excel open UTF-8 correctly. */
export function downloadCsv(filename: string, rows: ReadonlyArray<ReadonlyArray<string | number | undefined>>): void {
  const blob = new Blob(['\uFEFF' + toCsv(rows)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

const two = (n: number) => String(n).padStart(2, '0');

/** `base_yyyyMMdd-HHmm.ext` in local time, so files saved on one day do not overwrite each other. */
export function stampedFileName(base: string, ext: string, now = new Date()): string {
  const day = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}`;
  return `${base}_${day}-${two(now.getHours())}${two(now.getMinutes())}.${ext}`;
}
