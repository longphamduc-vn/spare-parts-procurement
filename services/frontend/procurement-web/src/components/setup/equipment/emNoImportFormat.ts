/**
 * The EM No file: only the typed columns (EM_NO_INPUT_COLUMNS, API names) with the header row; factory,
 * shop, group line, floor and line are read from the code. One template for the toolbar and the dialog.
 */
import { EM_NO_INPUT_COLUMNS, emNoInputRow, emNoRecord, type EmNoImportRow } from '../../../utils/masterData';
import { errorRowsTable } from '../../../utils/importErrors';
import { stampedFileName } from '../../../utils/csv';

/** The template's file name, stamped with the time it is saved. */
export const emNoTemplateFile = () => stampedFileName('em_no_template', 'xlsx');

export const EM_NO_TEMPLATE: readonly (readonly string[])[] = [
  EM_NO_INPUT_COLUMNS,
  emNoInputRow(
    emNoRecord({
      emNo: 'HWBMTL21EC0101', process: 'Assembly', modelProduct: 'Model A1', machine: 'CLEAN', unit: 'LOADING', assembly: 'BUFFER STAGE 1-1',
      element: '', maker: 'MAKER-01', team: 'Assembly Team 1',
    }),
  ),
];

type Column = (typeof EM_NO_INPUT_COLUMNS)[number];
const REQUIRED: readonly Column[] = ['em_no', 'process', 'machine', 'team'];

/** Help text key (`setup.equipment.import.col.<key>`) of each column. */
const HELP_KEY: Record<Column, string> = {
  em_no: 'emNo', process: 'process', model_product: 'model', machine: 'machine', unit: 'unit', assembly: 'assembly', element: 'element',
  maker: 'maker', team: 'team', budget_code: 'budget', budget_name: 'budget',
};

export const emNoColumnHelp = (t: (key: string) => string) =>
  EM_NO_INPUT_COLUMNS.map((title) => ({ title, required: REQUIRED.includes(title), values: t(`setup.equipment.import.col.${HELP_KEY[title]}`) }));

/** The rows with errors and their messages; a row's number is its line in the table. */
export function emNoErrorRows(table: readonly (readonly string[])[], rows: readonly EmNoImportRow[], text: (row: EmNoImportRow) => string[]): string[][] {
  const byLine = new Map<number, string[]>();
  for (const r of rows) if (r.errors.length) byLine.set(r.row, text(r));
  return errorRowsTable(table, byLine);
}
