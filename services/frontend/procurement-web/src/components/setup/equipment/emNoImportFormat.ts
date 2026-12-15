/**
 * The EM No file: only the typed columns (EM_NO_INPUT_COLUMNS, API names) with the header row; factory,
 * shop, group line, floor and line are read from the code. One template for the toolbar and the dialog.
 */
import type { MasterData } from '../../../utils/masterData';
import type { LineConfig } from '../../../types/masterData';
import type { EmNoRecord } from '../../../types/equipment';
import { emNoToApi, lineToApi, type ApiRow, type MasterError, type MasterKind } from '../../../services/masterApi';
import { EM_NO_INPUT_COLUMNS, emNoInputRow, emNoRecord, type EmNoImportRow } from '../../../utils/masterData';
import { errorRowsTable } from '../../../utils/importErrors';
import { stampedFileName } from '../../../utils/csv';

/** The template's file name, stamped with the time it is saved. */
export const emNoTemplateFile = () => stampedFileName('em_no_template', 'xlsx');

/** The header and one example row, with a process and a team that exist, so the example imports as it is. */
export function emNoTemplate(master: Pick<MasterData, 'processes' | 'teams'>): string[][] {
  const process = master.processes.find((p) => p.active)?.name ?? 'Assembly';
  const team = master.teams[0]?.name ?? 'Assembly Team 1';
  const example = emNoRecord({
    emNo: 'HWBMTL21EC0101', process, machine: 'CLEAN', unit: 'LOADING', assembly: 'BUFFER STAGE 1-1', element: '', maker: 'MAKER-01', team,
  });
  return [[...EM_NO_INPUT_COLUMNS], emNoInputRow(example)];
}

type Column = (typeof EM_NO_INPUT_COLUMNS)[number];
const REQUIRED: readonly Column[] = ['em_no', 'process', 'machine', 'team'];

/** Help text key (`setup.equipment.import.col.<key>`) of each column. */
const HELP_KEY: Record<Column, string> = {
  em_no: 'emNo', process: 'process', machine: 'machine', unit: 'unit', assembly: 'assembly', element: 'element',
  maker: 'maker', team: 'team', budget_code: 'budget', budget_name: 'budget',
};

export const emNoColumnHelp = (t: (key: string) => string) =>
  EM_NO_INPUT_COLUMNS.map((title) => ({ title, required: REQUIRED.includes(title), values: t(`setup.equipment.import.col.${HELP_KEY[title]}`) }));

type SaveBatch = (kind: MasterKind, upserts: ApiRow[], deletes: string[]) => Promise<MasterError[]>;

/** Save an import: the new lines first (an EM No must sit on a line that exists), then the EM Nos. */
export async function saveEmNoImport(saveBatch: SaveBatch, newLines: readonly LineConfig[], records: readonly Omit<EmNoRecord, 'id'>[]): Promise<MasterError[]> {
  const lineProblems = newLines.length ? await saveBatch('lines', newLines.map(lineToApi), []) : [];
  return lineProblems.length ? lineProblems : saveBatch('em-nos', records.map(emNoToApi), []);
}

/** The rows with errors and their messages; a row's number is its line in the table. */
export function emNoErrorRows(table: readonly (readonly string[])[], rows: readonly EmNoImportRow[], text: (row: EmNoImportRow) => string[]): string[][] {
  const byLine = new Map<number, string[]>();
  for (const r of rows) if (r.errors.length) byLine.set(r.row, text(r));
  return errorRowsTable(table, byLine);
}
