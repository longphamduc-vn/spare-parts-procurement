import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Download, Loader2, Plus, Redo2, RotateCcw, Save, Trash2, Undo2 } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { toCell, type CellValue } from './cells';
import { generalErrors, gridState, storedUid } from './changes';
import type { CellMark, EngineColumn, EngineHandle } from './engine/types';
import type { Draft, GridChanges, GridColumn, GridSaveError } from './types';
import { buttonClass } from '../common/Drawer';

export interface DataGridProps<T> {
  columns: GridColumn<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  /** Column holding the row key (code). */
  keyColumn: string;
  canEdit: boolean;
  /** Name for screen readers and the CSV file. */
  label: string;
  height?: number;
  /** Save the changes; resolve with the server's problems, or an empty list when saved. */
  onSave: (changes: GridChanges) => Promise<GridSaveError[]>;
  /** Text under the toolbar (what to paste, rules). */
  hint?: React.ReactNode;
  /** Treat every initial row as a new unsaved row (e.g. EMS import preview). */
  allNew?: boolean;
  /** Custom label for the primary save button. */
  saveLabel?: string;
  /** The rows are given: no add or delete buttons (e.g. requisitions in the appraisal). */
  fixedRows?: boolean;
  /** Called live whenever unsaved cell edits change (for real-time summaries). */
  onDraftChange?: (changes: GridChanges) => void;
  /** Called when the user double-clicks a read-only cell in a row (e.g. to open a detail drawer). */
  onRowOpen?: (key: string) => void;
}

const btn =
  'inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-surface dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 text-slate-700 dark:text-slate-200';

function engineColumn<T>(c: GridColumn<T>): EngineColumn {
  const base = { title: c.required ? `${c.title} *` : c.title, width: c.width ?? 120, readOnly: c.readOnly };
  if (c.type === 'select' || c.type === 'multiselect') {
    return { ...base, type: 'dropdown', multiple: c.type === 'multiselect', source: (c.options ?? []).map((o) => ({ id: o.value, name: o.label })) };
  }
  return { ...base, type: c.type === 'number' ? 'numeric' : c.type };
}

/**
 * Excel-like grid (docs/data-grid-plan.md, section 4): type, paste from Excel, add and delete rows,
 * then save every change at once. New rows are green, changed rows yellow, bad cells red (the
 * reason shows on hover). Nothing is saved while a cell is wrong. The spreadsheet library is
 * loaded on first use and stays inside engine/.
 */
export function DataGrid<T>({ columns, rows, rowKey, keyColumn, canEdit, label, height = 420, onSave, hint, allNew = false, saveLabel, fixedRows = false, onDraftChange, onRowOpen }: DataGridProps<T>) {
  const { t } = useLanguage();
  const host = useRef<HTMLDivElement>(null);
  const wrapper = useRef<HTMLDivElement>(null);
  const engine = useRef<EngineHandle | null>(null);
  const marks = useRef(new Map<string, CellMark>());
  const justSaved = useRef(false);
  const [matrix, setMatrix] = useState<{ uid: string; cells: CellValue[] }[]>([]);
  const [serverErrors, setServerErrors] = useState<GridSaveError[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [saving, setSaving] = useState(false);

  const stored = useMemo(() => {
    const map = new Map<string, Draft>();
    if (!allNew) {
      for (const r of rows) map.set(rowKey(r), Object.fromEntries(columns.map((c) => [c.key, c.get(r)])));
    }
    return map;
  }, [rows, rowKey, columns, allNew]);
  const initial = useMemo(() => {
    if (allNew) {
      return rows.map((r, i) => [`n:${i}`, ...columns.map((c) => toCell(c, c.get(r)))] as CellValue[]);
    }
    return [...stored.entries()].map(([key, d]) => [storedUid(key), ...columns.map((c) => toCell(c, d[c.key]))] as CellValue[]);
  }, [rows, stored, columns, allNew]);

  const readMatrix = useCallback(() => {
    const data = engine.current?.getData() ?? [];
    setMatrix(data.map((r) => ({ uid: String(r[0] ?? ''), cells: r.slice(1) })));
  }, []);

  const state = useMemo(() => gridState(columns, keyColumn, stored, matrix, serverErrors), [columns, keyColumn, stored, matrix, serverErrors]);
  const general = generalErrors(state);
  const cellErrors = [...state.errors.keys()].filter((k) => !k.endsWith(':')).length;
  const counts = {
    added: state.rows.filter((r) => r.status === 'new').length,
    changed: state.rows.filter((r) => r.status === 'changed').length,
    deleted: state.deletes.length,
  };

  const draftCbRef = useRef(onDraftChange);
  draftCbRef.current = onDraftChange;
  const lastDraftSig = useRef('');
  useEffect(() => {
    if (!draftCbRef.current) return;
    const upserts = state.rows
      .filter((r) => r.status === 'new' || r.status === 'changed')
      .map((r) => ({ key: r.key, draft: r.draft, isNew: r.status === 'new' }));
    const sig = JSON.stringify({ upserts, deletes: state.deletes });
    if (sig === lastDraftSig.current) return;
    lastDraftSig.current = sig;
    draftCbRef.current({ upserts, deletes: state.deletes });
  }, [state]);

  // The engine is rebuilt only when the columns (titles, types, options) or the rights change.
  const signature = JSON.stringify(columns.map((c) => [c.key, c.title, c.type, c.required, c.readOnly, c.options])) + canEdit;
  const columnsRef = useRef(columns);
  columnsRef.current = columns;
  const initialRef = useRef(initial);
  initialRef.current = initial;

  useEffect(() => {
    let cancelled = false;
    const hostEl = host.current;
    setStatus('loading');
    import('./engine/jspreadsheet')
      .then(({ createEngine }) => {
        if (cancelled || !host.current) return;
        engine.current = createEngine(host.current, {
          columns: columnsRef.current.map(engineColumn),
          data: initialRef.current,
          readOnly: !canEdit,
          height,
          fileName: label,
          onChange: () => {
            setServerErrors((e) => (e.length ? [] : e));
            readMatrix();
          },
          mark: (x, y) => marks.current.get(`${x}:${y}`) ?? null,
        });
        readMatrix();
        setStatus('ready');
      })
      .catch((err) => {
        console.error('[DataGrid] the grid could not start', err);
        if (!cancelled) setStatus('failed');
      });
    return () => {
      cancelled = true;
      engine.current?.destroy();
      engine.current = null;
      if (hostEl) hostEl.innerHTML = '';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rebuilt on the column signature only
  }, [signature, height, label, readMatrix]);

  // New data from the server: shown when nothing is pending, or right after a save.
  useEffect(() => {
    if (!engine.current) return;
    if (allNew || state.dirty === 0 || justSaved.current) {
      justSaved.current = false;
      engine.current.setData(initial);
      readMatrix();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the stored rows change
  }, [initial]);

  // Marks: green new rows, yellow changed rows, red bad cells.
  useEffect(() => {
    const next = new Map<string, CellMark>();
    for (const r of state.rows) {
      if (r.status === 'same') continue;
      columns.forEach((c, x) => next.set(`${x}:${r.index}`, { className: r.status === 'new' ? 'dg-new' : 'dg-changed' }));
    }
    columns.forEach((c, x) => {
      if (c.readOnly) {
        for (const r of state.rows) {
          const val = String(r.draft[c.key] ?? '');
          const title = val.length > 24 ? val : undefined;
          next.set(`${x}:${r.index}`, {
            ...next.get(`${x}:${r.index}`),
            className: `${next.get(`${x}:${r.index}`)?.className ?? ''} dg-readonly`.trim(),
            ...(title ? { title } : {}),
          });
        }
      }
    });
    for (const [k, message] of state.errors) {
      const [y, key] = k.split(':');
      const xs = key ? [columns.findIndex((c) => c.key === key)] : columns.map((_, i) => i);
      for (const x of xs) if (x >= 0) next.set(`${x}:${y}`, { className: 'dg-error', title: message });
    }
    marks.current = next;
    engine.current?.repaint([...next.keys()].map((k) => k.split(':').map(Number) as [number, number]));
  }, [state, columns]);

  const rowOpenRef = useRef(onRowOpen);
  rowOpenRef.current = onRowOpen;
  const rowsRef = useRef(state.rows);
  rowsRef.current = state.rows;
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const onDblClick = (ev: MouseEvent) => {
      if (!rowOpenRef.current) return;
      const td = (ev.target as HTMLElement | null)?.closest('td');
      if (!td || !td.classList.contains('dg-readonly')) return;
      const yAttr = td.getAttribute('data-y');
      const y = yAttr !== null ? Number(yAttr) : NaN;
      if (Number.isNaN(y)) return;
      const row = rowsRef.current.find((r) => r.index === y);
      if (row && row.key) rowOpenRef.current(row.key);
    };
    el.addEventListener('dblclick', onDblClick);
    return () => el.removeEventListener('dblclick', onDblClick);
  }, [status]);

  const save = useCallback(async () => {
    if (!canEdit || saving || state.dirty === 0 || state.errors.size > 0) return;
    setSaving(true);
    try {
      const problems = await onSave(state.changes);
      if (problems.length) setServerErrors(problems);
      else {
        justSaved.current = true;
        setServerErrors([]);
      }
    } finally {
      setSaving(false);
    }
  }, [canEdit, saving, state, onSave]);

  const discard = () => {
    setServerErrors([]);
    engine.current?.setData(initial);
    readMatrix();
  };

  // Ctrl+S saves; leaving the page with unsaved changes asks first.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && wrapper.current?.contains(document.activeElement)) {
        e.preventDefault();
        void save();
      }
    };
    const onLeave = (e: BeforeUnloadEvent) => {
      if (state.dirty > 0) e.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    window.addEventListener('beforeunload', onLeave);
    return () => {
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('beforeunload', onLeave);
    };
  }, [save, state.dirty]);

  const blocked = state.errors.size > 0;
  return (
    <div ref={wrapper} className="dg-root space-y-2 text-xs" aria-label={label} tabIndex={-1}>
      {canEdit && (
        <div className="flex flex-wrap items-center gap-1.5" role="toolbar" aria-label={t('grid.toolbar', 'Grid actions')}>
          {!fixedRows && (
            <>
          <button type="button" className={btn} onClick={() => engine.current?.addRows(1)} disabled={status !== 'ready'}>
            <Plus className="w-3.5 h-3.5" /> {t('grid.addRow', 'Add row')}
          </button>
          <button type="button" className={btn} onClick={() => engine.current?.addRows(10)} disabled={status !== 'ready'}>
            +10
          </button>
          <button type="button" className={btn} onClick={() => engine.current?.deleteSelectedRows()} disabled={status !== 'ready'}>
            <Trash2 className="w-3.5 h-3.5" /> {t('grid.deleteRows', 'Delete selected rows')}
          </button>
            </>
          )}
          <button type="button" className={btn} onClick={() => engine.current?.undo()} disabled={status !== 'ready'} aria-label={t('grid.undo', 'Undo')}>
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button type="button" className={btn} onClick={() => engine.current?.redo()} disabled={status !== 'ready'} aria-label={t('grid.redo', 'Redo')}>
            <Redo2 className="w-3.5 h-3.5" />
          </button>
          <button type="button" className={`${buttonClass.secondary} whitespace-nowrap`} onClick={() => engine.current?.download()} disabled={status !== 'ready'}>
            <Download className="w-3.5 h-3.5" /> {t('common.export')}
          </button>
          <span className="flex-1" />
          <span className="text-slate-500 dark:text-slate-400" role="status">
            {state.dirty === 0
              ? t('grid.noChanges', 'No changes')
              : t('grid.counts', '{{added}} new · {{changed}} changed · {{deleted}} deleted', counts)}
            {cellErrors > 0 && <b className="text-rose-600"> · {t('grid.problems', '{{count}} cells to fix', { count: cellErrors })}</b>}
          </span>
          <button type="button" className={btn} onClick={discard} disabled={state.dirty === 0 || saving}>
            <RotateCcw className="w-3.5 h-3.5" /> {t('grid.discard', 'Discard')}
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={state.dirty === 0 || blocked || saving}
            title={blocked ? t('grid.fixFirst', 'Fix the red cells first (hover them to see why).') : 'Ctrl+S'}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg font-bold bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            {saveLabel ? `${saveLabel} (${state.dirty})` : t('grid.save', 'Save ({{count}})', { count: state.dirty })}
          </button>
        </div>
      )}
      {hint && <p className="text-slate-500 dark:text-slate-400">{hint}</p>}
      {general.length > 0 && (
        <div role="alert" className="flex gap-2 px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <ul className="space-y-0.5">
            {general.slice(0, 5).map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
      )}
      {status === 'loading' && (
        <p role="status" className="flex items-center gap-1.5 text-slate-500 py-6 dark:text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin" /> {t('grid.loading', 'Opening the grid…')}
        </p>
      )}
      {status === 'failed' && (
        <p role="alert" className="text-rose-600 py-6">
          {t('grid.failed', 'The grid could not start in this browser. Use the list view.')}
        </p>
      )}
      <div ref={host} className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800" />
    </div>
  );
}
