import { CORRECTABLE_FIELDS, type CorrectableField, type CorrectionRow, type EmsPoLine } from '../../services/emsPoApi';
import { stampedFileName } from '../../utils/csv';
import type { XlsxCell } from '../../utils/xlsx';
import { STATUS_LABEL } from './poLines';

/**
 * One Excel layout for export and import: an exported file, edited in the correction columns, is
 * imported as it is. Import reads only "WO No" and the correction columns; the others are facts,
 * the EMS value of each correction column among them ("EMS Budget team").
 */
export const WO_COLUMN = 'WO No';

export const CORRECTION_COLUMN: Record<CorrectableField, string> = {
  budget_dept: 'Budget team',
  budget_dept_code: 'Budget team code',
  em_no: 'EM No',
  requestor_name: 'Requestor',
  requestor_dept: 'Requestor department',
};

const FACTS: [string, (l: EmsPoLine) => XlsxCell][] = [
  ['PRV', (l) => l.prv_no],
  ['PO request', (l) => l.po_request_no],
  ['PO No', (l) => l.po_no],
  ['Q-Code', (l) => l.item],
  ['Description', (l) => l.item_desc],
  ['Status', (l) => STATUS_LABEL[l.status]],
  ['Emergency', (l) => (l.is_emergency ? 'Y' : '')],
  ['Request date', (l) => l.request_date],
  ['PO qty', (l) => l.po_qty],
  ['Received qty', (l) => l.receiving_qty],
  ['Issued qty', (l) => l.issue_qty],
  ['Unit price', (l) => l.unit_price],
  ['Price provisional', (l) => (l.price_provisional ? 'Y' : '')],
  ['Delivery date', (l) => l.delivery_confirm_date],
  ['Received date', (l) => l.receiving_date],
  ['Vendor', (l) => l.vendor_name],
  ['Set aside', (l) => (l.ignored ? l.ignore_note || 'Y' : '')],
];

const EMS_FACTS: [string, (l: EmsPoLine) => XlsxCell][] = CORRECTABLE_FIELDS.map((f) => [`EMS ${CORRECTION_COLUMN[f]}`, (l) => l.ems_values[f]]);
const ALL_FACTS = [...EMS_FACTS, ...FACTS];

export const EXPORT_HEADER = [WO_COLUMN, ...CORRECTABLE_FIELDS.map((f) => CORRECTION_COLUMN[f]), ...ALL_FACTS.map(([title]) => title)];

/** The export rows, header first; the correction columns hold the values the app uses. */
export function exportRows(lines: readonly EmsPoLine[]): XlsxCell[][] {
  return [EXPORT_HEADER, ...lines.map((l) => [l.wo_no, ...CORRECTABLE_FIELDS.map((f) => l[f]), ...ALL_FACTS.map(([, cell]) => cell(l))])];
}

export const TEMPLATE_ROWS: string[][] = [[WO_COLUMN, ...CORRECTABLE_FIELDS.map((f) => CORRECTION_COLUMN[f])]];

export const exportFileName = () => stampedFileName('po_lines', 'xlsx');
export const templateFileName = () => stampedFileName('po_corrections_template', 'xlsx');

/** A problem of one pasted row, before anything is sent. */
export type RowProblem = 'noWo' | 'duplicateWo' | 'tooLong';

/** procurement-api keeps at most this many characters in a corrected value (ems_po_edit.MAX_VALUE). */
export const MAX_VALUE = 200;

export interface ImportRow {
  /** Row number in the sheet, the header being row 1. */
  line: number;
  woNo: string;
  values: Partial<Record<CorrectableField, string>>;
  problem: RowProblem | null;
}

export interface ParsedImport {
  /** False when the header has no "WO No" column or no correction column. */
  headerOk: boolean;
  fields: CorrectableField[];
  rows: ImportRow[];
}

const norm = (s: string) => s.trim().toLowerCase();

/** Reads the pasted table: "WO No" and whichever correction columns it has (a missing column is left alone). */
export function parseImport(table: readonly (readonly string[])[]): ParsedImport {
  const header = (table[0] ?? []).map(norm);
  const woAt = header.indexOf(norm(WO_COLUMN));
  const columns = CORRECTABLE_FIELDS.map((f) => [f, header.indexOf(norm(CORRECTION_COLUMN[f]))] as const).filter(([, at]) => at >= 0);
  const fields = columns.map(([f]) => f);
  if (woAt < 0 || !fields.length) return { headerOk: false, fields, rows: [] };
  const seen = new Set<string>();
  const rows: ImportRow[] = [];
  table.slice(1).forEach((cells, i) => {
    if (cells.every((c) => !c.trim())) return;
    const woNo = (cells[woAt] ?? '').trim();
    const values = Object.fromEntries(columns.map(([f, at]) => [f, (cells[at] ?? '').trim()]));
    const tooLong = Object.values(values).some((v) => v.length > MAX_VALUE);
    const problem: RowProblem | null = !woNo ? 'noWo' : seen.has(woNo) ? 'duplicateWo' : tooLong ? 'tooLong' : null;
    seen.add(woNo);
    rows.push({ line: i + 2, woNo, values, problem });
  });
  return { headerOk: true, fields, rows };
}

/** The corrections to send, each with the sheet row it came from (server errors name their position). */
export function correctionsOf(rows: readonly ImportRow[]): { items: CorrectionRow[]; lines: number[] } {
  const items: CorrectionRow[] = [];
  const lines: number[] = [];
  for (const row of rows) {
    if (row.problem) continue;
    for (const [field, value] of Object.entries(row.values)) {
      items.push({ wo_no: row.woNo, field: field as CorrectableField, value: value ?? '' });
      lines.push(row.line);
    }
  }
  return { items, lines };
}
