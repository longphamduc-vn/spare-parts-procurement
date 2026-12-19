/**
 * The EM No file: only the typed columns (EM_NO_INPUT_COLUMNS, API names) with the header row; factory,
 * shop, group line, floor and line are read from the code. One template for the toolbar and the dialog.
 */
import type { MasterData } from '../../../utils/masterData';
import type { EmNoRecord } from '../../../types/equipment';
import { emNoToApi, type ApiRow, type MasterError, type MasterKind } from '../../../services/masterApi';
import { EM_NO_INPUT_COLUMNS, emNoInputRow, emNoRecord, type EmNoImportRow } from '../../../utils/masterData';
import { errorRowsTable } from '../../../utils/importErrors';
import { stampedFileName } from '../../../utils/csv';

/** The template's file name, stamped with the time it is saved. */
export const emNoTemplateFile = () => stampedFileName('em_no_template', 'xlsx');

type Column = (typeof EM_NO_INPUT_COLUMNS)[number];
const REQUIRED: readonly Column[] = ['em_no', 'process', 'machine', 'team'];
/** Title Case labels for Excel export/template; parser normalizes spaces to '_' so old snake_case files keep importing. */
const HEADER_LABEL: Record<Column, string> = {
  em_no: 'EM No', process: 'Process', machine: 'Machine', unit: 'Unit', assembly: 'Assembly', element: 'Element',
  maker: 'Maker', team: 'Team',
};

/** The header and one example row, with a process and a team that exist, so the example imports as it is. */
export function emNoTemplate(master: Pick<MasterData, 'processes' | 'teams'>): string[][] {
  const process = master.processes.find((p) => p.active)?.name ?? 'Assembly';
  const team = master.teams[0]?.name ?? 'Assembly Team 1';
  const example = emNoRecord({
    emNo: 'HWBMTL21EC0101', process, machine: 'CLEAN', unit: 'LOADING', assembly: 'BUFFER STAGE 1-1', element: '', maker: 'MAKER-01', team,
  });
  return [EM_NO_INPUT_COLUMNS.map((c) => HEADER_LABEL[c]), emNoInputRow(example)];
}

/** Help text key (`setup.equipment.import.col.<key>`) of each column. */
const HELP_KEY: Record<Column, string> = {
  em_no: 'emNo', process: 'process', machine: 'machine', unit: 'unit', assembly: 'assembly', element: 'element',
  maker: 'maker', team: 'team',
};

export const emNoColumnHelp = (t: (key: string) => string) =>
  EM_NO_INPUT_COLUMNS.map((col) => ({ title: HEADER_LABEL[col], required: REQUIRED.includes(col), values: t(`setup.equipment.import.col.${HELP_KEY[col]}`) }));

type SaveBatch = (kind: MasterKind, upserts: ApiRow[], deletes: string[]) => Promise<MasterError[]>;

/** Save an import: the EM Nos in one batch (a new line comes with its EM Nos). */
export const saveEmNoImport = (saveBatch: SaveBatch, records: readonly Omit<EmNoRecord, 'id'>[]): Promise<MasterError[]> =>
  saveBatch('equipment', records.map(emNoToApi), []);

/** The rows with errors and their messages; a row's number is its line in the table. */
export function emNoErrorRows(table: readonly (readonly string[])[], rows: readonly EmNoImportRow[], text: (row: EmNoImportRow) => string[]): string[][] {
  const byLine = new Map<number, string[]>();
  for (const r of rows) if (r.errors.length) byLine.set(r.row, text(r));
  return errorRowsTable(table, byLine);
}
