import type { CellValue } from '../cells';

/** What DataGrid needs from a spreadsheet library. Column 0 holds the row uid (hidden). */
export interface EngineColumn {
  title: string;
  width: number;
  type: 'text' | 'numeric' | 'dropdown' | 'checkbox';
  /** dropdown: values and labels. */
  source?: { id: string; name: string }[];
  multiple?: boolean;
  readOnly?: boolean;
}

export interface CellMark {
  className?: string;
  title?: string;
}

export interface EngineOptions {
  columns: EngineColumn[];
  /** Rows: [uid, ...cells]. */
  data: CellValue[][];
  readOnly: boolean;
  height: number;
  fileName: string;
  /** Any edit: cells, paste, rows added / deleted / moved, undo, redo, sort. */
  onChange: () => void;
  /** Mark of a data cell (x without the uid column), read when a cell is drawn. */
  mark: (x: number, y: number) => CellMark | null;
}

export interface EngineHandle {
  /** Rows: [uid, ...cells]. */
  getData: () => CellValue[][];
  setData: (rows: CellValue[][]) => void;
  addRows: (count: number) => void;
  /** Delete the selected rows; returns how many. */
  deleteSelectedRows: () => number;
  undo: () => void;
  redo: () => void;
  download: () => void;
  /** Redraw the marks of these data cells (and of the ones marked before). */
  repaint: (cells: Iterable<[number, number]>) => void;
  destroy: () => void;
}

export type CreateEngine = (element: HTMLDivElement, options: EngineOptions) => EngineHandle;
