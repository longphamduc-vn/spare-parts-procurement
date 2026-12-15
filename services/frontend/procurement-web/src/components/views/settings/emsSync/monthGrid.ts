import type { EmsSource, EmsSyncBlock } from '../../../../services/emsPoApi';

/** State of one month cell: never loaded, loaded with open lines, loaded and all closed, failed. */
export type CellState = 'missing' | 'open' | 'done' | 'failed';

export interface MonthCell {
  month: string;
  state: CellState;
  block?: EmsSyncBlock;
}

export interface YearRow {
  year: number;
  /** Twelve cells, January first; null before the first month or after the current one. */
  cells: (MonthCell | null)[];
}

const pad = (n: number) => String(n).padStart(2, '0');

export const monthKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;

export function cellState(block: EmsSyncBlock | undefined): CellState {
  if (!block) return 'missing';
  if (!block.ok) return 'failed';
  return block.open_lines > 0 ? 'open' : 'done';
}

/** The years of ``source`` from ``firstMonth`` to ``currentMonth`` (YYYY-MM), newest year first. */
export function buildYears(blocks: EmsSyncBlock[], source: EmsSource, firstMonth: string, currentMonth: string): YearRow[] {
  const byMonth = new Map(blocks.filter((b) => b.source === source).map((b) => [b.month, b]));
  const [firstYear] = firstMonth.split('-').map(Number);
  const [lastYear] = currentMonth.split('-').map(Number);
  if (!firstYear || !lastYear || firstMonth > currentMonth) return [];
  const rows: YearRow[] = [];
  for (let year = lastYear; year >= firstYear; year -= 1) {
    const cells = Array.from({ length: 12 }, (_, i) => {
      const month = `${year}-${pad(i + 1)}`;
      if (month < firstMonth || month > currentMonth) return null;
      const block = byMonth.get(month);
      return { month, state: cellState(block), block };
    });
    rows.push({ year, cells });
  }
  return rows;
}

/** Cells of each state, for the legend and the backfill progress. */
export function countStates(rows: YearRow[]): Record<CellState, number> {
  const out: Record<CellState, number> = { missing: 0, open: 0, done: 0, failed: 0 };
  for (const row of rows) for (const cell of row.cells) if (cell) out[cell.state] += 1;
  return out;
}
