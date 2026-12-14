/** Title of the column the error file adds; an import skips it. */
export const ERRORS_COLUMN = 'errors';

/**
 * The rows of an imported table that have errors, as a table to download: the file's header with an
 * "errors" column, then each such row with its messages. Fixed, the file imports again as it is.
 * A table without a header row (a pasted list of codes) gets one: "Q-Code 1", "Q-Code 2", ….
 */
export function errorRowsTable(
  table: readonly (readonly string[])[],
  errorsByLine: ReadonlyMap<number, readonly string[]>,
  hasHeader = true,
): string[][] {
  if (!table.length || !errorsByLine.size) return [];
  // A file that is itself an error file: its old messages give way to the new ones.
  const oldErrors = hasHeader ? table[0].findIndex((h) => h.trim().toLowerCase() === ERRORS_COLUMN) : -1;
  if (oldErrors >= 0) table = table.map((r) => r.filter((_, j) => j !== oldErrors));
  const width = Math.max(...table.map((r) => r.length));
  const pad = (row: readonly string[]) => [...row, ...Array<string>(width - row.length).fill('')];
  const header = hasHeader ? pad(table[0]) : Array.from({ length: width }, (_, i) => `Q-Code ${i + 1}`);
  const out = [[...header, ERRORS_COLUMN]];
  table.forEach((row, i) => {
    const messages = errorsByLine.get(i + 1);
    if ((i > 0 || !hasHeader) && messages?.length) out.push([...pad(row), messages.join('; ')]);
  });
  return out;
}
