/**
 * Excel-like grid (docs/data-grid-plan.md, section 4). Screens only know these types and
 * <DataGrid>; the spreadsheet library stays inside engine/ and can be swapped.
 */

/** A cell value as the screen sees it (multiselect: a list of codes). */
export type GridValue = string | number | boolean | string[];

export interface GridOption {
  value: string;
  label: string;
}

export interface GridColumn<T> {
  /** Name of the value in the row draft. */
  key: string;
  title: string;
  type: 'text' | 'number' | 'select' | 'multiselect' | 'checkbox';
  width?: number;
  required?: boolean;
  /** Codes: stored in capitals. */
  upper?: boolean;
  /** select / multiselect: allowed values; a pasted label is turned into its value. */
  options?: GridOption[];
  /** Shown only, never saved (e.g. "used by"). */
  readOnly?: boolean;
  /** Field name in server errors, when it differs from `key` (e.g. sort_order). */
  apiField?: string;
  /** The value of a stored row. */
  get: (row: T) => GridValue;
  /** Extra check: a message, or null when the value is fine. */
  validate?: (value: GridValue, draft: Draft) => string | null;
}

/** The values of one grid row, by column key. */
export type Draft = Record<string, GridValue>;

export type RowStatus = 'same' | 'new' | 'changed';

/** A problem the server reported for a row (by key) and field. */
export interface GridSaveError {
  key: string;
  field: string | null;
  message: string;
}

export interface GridChanges {
  /** New and changed rows, with the stored row they replace (null: new). */
  upserts: { draft: Draft; key: string; isNew: boolean }[];
  /** Keys of the stored rows that are no longer in the grid. */
  deletes: string[];
}
