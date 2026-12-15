/**
 * The pasted organisation table (docs/plans/org-structure-plan.md): Department, Team, Part, Unit,
 * Process, Budget Team; one row per Unit and Process, a row with only Department and Team is a
 * support team. Names are sent as pasted (outer spaces cut): the server matches them to EMS exactly.
 */
import { stampedFileName } from '../../../utils/csv';
import { parseDelimited } from '../../../utils/csv';
import { errorRowsTable } from '../../../utils/importErrors';
import type { Translate } from '../../../i18n/translate';
import type { OrgImportRow, OrgRowIssue, OrgRowReport } from '../../../types/masterData';

/** Column titles of the file, as the template has them (not translated: they are the format). */
export const ORG_COLUMNS = ['Department', 'Team', 'Part', 'Unit', 'Process', 'Budget Team'] as const;
const FIELDS: readonly (keyof OrgImportRow)[] = ['department', 'team', 'part', 'unit', 'process', 'budget_team'];

/** File name of the template, the same from the toolbar and from the import dialog. */
/** The template's file name, stamped with the time it is saved. */
export const orgTemplateFile = () => stampedFileName('organisation_template', 'xlsx');

export const ORG_TEMPLATE: readonly (readonly string[])[] = [
  ORG_COLUMNS,
  ['Department of Assembly', 'Assembly Technology Team 1', 'Bonding Part', 'Bonding Unit A', 'BD', 'Assembly Technology Team 1'],
  ['Department of Assembly', 'Assembly Technology Team 1', 'Bonding Part', 'Bonding Unit A', 'DB', 'Assembly Technology Team 1'],
  ['Division of Business Support', 'Purchase Team', '', '', '', ''],
];

export interface OrgPaste {
  /** The table with a header row (the template's titles when the paste had none). */
  table: string[][];
  /** The data rows; row n of the server's report is `rows[n - 1]` and `table[n]`. */
  rows: OrgImportRow[];
}

const title = (s: string) => s.trim().toLowerCase().replace(/[\s_]+/g, ' ');
const TITLES = ORG_COLUMNS.map(title);

/** Reads the paste; a first row of column titles places the columns, else they are in template order. */
export function parseOrgPaste(text: string): OrgPaste {
  const parsed = text.trim() ? parseDelimited(text) : [];
  if (!parsed.length) return { table: [], rows: [] };
  const header = parsed[0].map(title);
  const hasHeader = header.includes(TITLES[0]) || header.includes(TITLES[1]);
  const index = hasHeader ? TITLES.map((h) => header.indexOf(h)) : TITLES.map((_, i) => i);
  const body = hasHeader ? parsed.slice(1) : parsed;
  const rows = body.map((cells): OrgImportRow => {
    const cell = (i: number) => (index[i] >= 0 ? (cells[index[i]] ?? '') : '');
    return { department: cell(0), team: cell(1), part: cell(2), unit: cell(3), process: cell(4), budget_team: cell(5) };
  });
  return { table: hasHeader ? parsed : [[...ORG_COLUMNS], ...parsed], rows };
}

/** The issue in the user's language; the server's English text when the code is new. */
export function issueText(t: Translate, issue: OrgRowIssue): string {
  const text = t(`org.import.issue.${issue.code}`, issue.message);
  if (!issue.field) return text;
  const column = ORG_COLUMNS[FIELDS.indexOf(issue.field)] ?? issue.field;
  return t('org.import.issueAt', { field: column, text });
}

/** The rows with errors, with their messages, to download and fix. */
export function orgErrorRows(paste: OrgPaste, reports: readonly OrgRowReport[], t: Translate): string[][] {
  const byLine = new Map<number, string[]>();
  for (const r of reports) if (r.errors.length) byLine.set(r.row + 1, r.errors.map((e) => issueText(t, e)));
  return errorRowsTable(paste.table, byLine);
}
