/**
 * DataGrid engine on Jspreadsheet CE (MIT, bundled: no CDN). The only file that knows the
 * library: replace it to change library (docs/data-grid-plan.md, section 8).
 */
import jspreadsheet from 'jspreadsheet-ce';
import 'jsuites/dist/jsuites.css';
import 'jspreadsheet-ce/dist/jspreadsheet.css';
import '../datagrid.css';
import type { CellValue } from '../cells';
import type { CreateEngine, EngineColumn } from './types';

const MARK_CLASSES = ['dg-error', 'dg-new', 'dg-changed', 'dg-readonly'];

function column(c: EngineColumn): jspreadsheet.Column {
  const base = { title: c.title, width: c.width, readOnly: c.readOnly, wordWrap: false };
  if (c.type === 'dropdown') {
    return { ...base, type: 'dropdown', source: c.source ?? [], autocomplete: true, multiple: !!c.multiple } as jspreadsheet.Column;
  }
  return { ...base, type: c.type } as jspreadsheet.Column;
}

export const createEngine: CreateEngine = (element, o) => {
  let quiet = 0;
  const changed = () => {
    if (!quiet) o.onChange();
  };
  const paint = (td: HTMLTableCellElement | undefined, x: number, y: number) => {
    if (!td) return;
    td.classList.remove(...MARK_CLASSES);
    td.removeAttribute('title');
    const m = x > 0 ? o.mark(x - 1, y) : null;
    if (m?.className) td.classList.add(...m.className.split(' '));
    if (m?.title) td.title = m.title;
  };

  const sheets = jspreadsheet(element, {
    worksheets: [
      {
        data: o.data,
        columns: [{ type: 'hidden', title: 'uid' } as jspreadsheet.Column, ...o.columns.map(column)],
        minDimensions: [o.columns.length + 1, 0],
        tableOverflow: true,
        tableHeight: `${o.height}px`,
        tableWidth: '100%',
        lazyLoading: o.data.length > 500,
        filters: true,
        search: true,
        editable: !o.readOnly,
        allowInsertRow: !o.readOnly,
        allowManualInsertRow: !o.readOnly,
        allowDeleteRow: !o.readOnly,
        allowInsertColumn: false,
        allowManualInsertColumn: false,
        allowDeleteColumn: false,
        allowRenameColumn: false,
        allowComments: false,
        columnDrag: false,
        csvFileName: o.fileName,
      },
    ],
    includeHeadersOnDownload: true,
    onafterchanges: changed,
    oninsertrow: changed,
    ondeleterow: changed,
    onmoverow: changed,
    onundo: changed,
    onredo: changed,
    onsort: changed,
    oncreatecell: (_ws, td, x, y) => paint(td, x, y),
  });
  const ws = sheets[0];
  let painted = new Set<string>();

  const cell = (x: number, y: number): HTMLTableCellElement | undefined => {
    try {
      return ws.getCellFromCoords(x, y) ?? undefined;
    } catch {
      return undefined; // row not drawn yet (lazy loading)
    }
  };

  return {
    getData: () => ws.getData() as CellValue[][],
    setData: (rows) => {
      quiet++;
      try {
        ws.setData(rows);
      } finally {
        quiet--;
      }
    },
    addRows: (count) => {
      ws.insertRow(count);
    },
    deleteSelectedRows: () => {
      const rows = ws.getSelectedRows(true);
      if (rows.length) ws.deleteRow(Math.min(...rows), rows.length);
      return rows.length;
    },
    undo: () => ws.undo(),
    redo: () => ws.redo(),
    download: () => ws.download(true),
    repaint: (cells) => {
      const next = new Set<string>();
      for (const [x, y] of cells) next.add(`${x + 1}:${y}`);
      for (const k of new Set([...painted, ...next])) {
        const [x, y] = k.split(':').map(Number);
        paint(cell(x, y), x, y);
      }
      painted = next;
    },
    destroy: () => {
      jspreadsheet.destroy(element as jspreadsheet.JspreadsheetInstanceElement, true);
    },
  };
};
