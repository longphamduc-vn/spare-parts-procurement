/**
 * The EM No file: the columns of the export (EM_NO_COLUMNS, API names) with the header row; one
 * template for the toolbar button and the import dialog.
 */
import { EM_NO_COLUMNS, emNoCsvRow, emNoRecord, type EmNoImportRow } from '../../../utils/masterData';
import { errorRowsTable } from '../../../utils/importErrors';

export const EM_NO_TEMPLATE_FILE = 'em_no_template.xlsx';

export const EM_NO_TEMPLATE: readonly (readonly string[])[] = [
  EM_NO_COLUMNS,
  emNoCsvRow(
    emNoRecord({
      emNo: 'HWBMTL21EC0101', process: 'PA', modelProduct: 'Model A1', machine: 'CLEAN', unit: 'LOADING', assembly: 'BUFFER STAGE 1-1',
      element: '', maker: 'MAKER-01', shop: '', team: 'Assembly Team 1',
    }),
  ),
];

type Column = (typeof EM_NO_COLUMNS)[number];
const REQUIRED: readonly Column[] = ['em_no', 'process', 'machine', 'team'];

/** Help text key (`setup.equipment.import.col.<key>`) of each column; factory to line share one. */
const HELP_KEY: Record<Column, string> = {
  em_no: 'emNo', factory: 'fromCode', zone: 'fromCode', group_line: 'fromCode', floor: 'fromCode', line: 'fromCode', shop: 'shop',
  process: 'process', model_product: 'model', machine: 'machine', unit: 'unit', assembly: 'assembly', element: 'element',
  maker: 'maker', team: 'team', budget_code: 'budget', budget_name: 'budget',
};

export const emNoColumnHelp = (t: (key: string) => string) =>
  EM_NO_COLUMNS.map((title) => ({ title, required: REQUIRED.includes(title), values: t(`setup.equipment.import.col.${HELP_KEY[title]}`) }));

/** The rows with errors and their messages; a row's number is its line in the table. */
export function emNoErrorRows(table: readonly (readonly string[])[], rows: readonly EmNoImportRow[], text: (row: EmNoImportRow) => string[]): string[][] {
  const byLine = new Map<number, string[]>();
  for (const r of rows) if (r.errors.length) byLine.set(r.row, text(r));
  return errorRowsTable(table, byLine);
}
