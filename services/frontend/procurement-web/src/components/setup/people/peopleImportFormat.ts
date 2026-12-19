import { stampedFileName } from '../../../utils/csv';
import { PERSONNEL_ROLE_ORDER } from '../../../utils/permissions';
import type { XlsxSheetOptions } from '../../../utils/xlsx';
import type { PersonnelMember } from '../../../types/personnel';
import { parseDelimited } from '../../../utils/csv';
import { errorRowsTable } from '../../../utils/importErrors';
import type { PersonnelImport } from '../../../utils/personnelImport';

/** Column keys in the order parsePersonnelRows reads them (utils/personnelImport.ts). */
export const PEOPLE_IMPORT_KEYS = ['name', 'employeeNo', 'team', 'email', 'phone', 'title', 'processes', 'role'] as const;
export const PEOPLE_IMPORT_COLUMNS = ['Name', 'Employee no.', 'Team', 'E-mail', 'Phone', 'Title', 'Processes', 'Role'] as const;

export const PEOPLE_TEMPLATE: readonly (readonly string[])[] = [
  PEOPLE_IMPORT_COLUMNS,
  ['Nguyen Van An', 'EMP-S001', 'TEAM-01', 'an.nguyen@example.com', '0900000001', 'Engineer', 'BD, DB', 'REQUESTOR'],
  ['Tran Thi Binh', 'EMP-S002', 'TEAM-01', '', '', 'Technician', '', 'VIEWER'],
];

/** The template file, the same from the toolbar and from the import dialog. */
/** The template and its file name, stamped with the time it is saved, shared by toolbar and modal. */
export const peopleTemplateFile = (hints?: Readonly<Record<number, string>>) => ({
  fileName: stampedFileName('people_template', 'xlsx'),
  rows: PEOPLE_TEMPLATE,
  sheet: {
    required: [0, 1, 2],
    lists: { 7: [...PERSONNEL_ROLE_ORDER] },
    textCols: [1, 4],
    ...(hints ? { hints } : {}),
  } satisfies XlsxSheetOptions,
});

export interface PeopleImportRow {
  line: number;
  employeeNo: string;
  name: string;
  team: string;
  errors: string[];
}

export interface PeopleImportPreview {
  /** The pasted table as read (header row included when there is one). */
  table: string[][];
  rows: PeopleImportRow[];
  members: Omit<PersonnelMember, 'id'>[];
  errorCount: number;
}

const LINE = /^Line (\d+)(?: \([^)]*\))?: /;

/**
 * The parser's result laid out per pasted line. parsePersonnelRows gives each row a member or an
 * error ("Line 3 (EMP-1): why") and skips only a header row, so a table with one row more than
 * members and errors together has a header.
 */
export function peopleImportPreview(text: string, parsed: PersonnelImport): PeopleImportPreview {
  const table = text.trim() ? parseDelimited(text) : [];
  const errorsByLine = new Map<number, string[]>();
  for (const message of parsed.errors) {
    const line = Number(LINE.exec(message)?.[1] ?? 0);
    errorsByLine.set(line, [...(errorsByLine.get(line) ?? []), message.replace(LINE, '')]);
  }
  const hasHeader = parsed.members.length + parsed.errors.length < table.length;
  const rows = table.slice(hasHeader ? 1 : 0).map((cols, i) => {
    const line = i + (hasHeader ? 2 : 1);
    return { line, name: (cols[0] ?? '').trim(), employeeNo: (cols[1] ?? '').trim().toUpperCase(), team: (cols[2] ?? '').trim(), errors: errorsByLine.get(line) ?? [] };
  });
  return { table, rows, members: parsed.members, errorCount: parsed.errors.length };
}

/** Rows with errors to download; a paste without a header gets the template's. */
export function peopleErrorRows(preview: PeopleImportPreview): string[][] {
  const withErrors = new Map(preview.rows.filter((r) => r.errors.length).map((r) => [r.line, r.errors]));
  const hasHeader = preview.rows[0]?.line === 2;
  const table = hasHeader ? preview.table : [[...PEOPLE_IMPORT_COLUMNS], ...preview.table];
  const shifted = hasHeader ? withErrors : new Map([...withErrors].map(([line, errs]) => [line + 1, errs]));
  return errorRowsTable(table, shifted);
}
