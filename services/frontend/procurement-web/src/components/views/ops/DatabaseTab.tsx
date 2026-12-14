import React, { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Eye, RotateCw } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { usePermissions } from '../../../hooks/usePermissions';
import { opsPath } from '../../../routes/config';
import type { DatabaseRows, DatabaseTable, JsonValue } from '../../../types/ops';
import { Drawer } from '../../common/Drawer';
import { FindInput } from '../../common/FindInput';
import { SortHeader } from '../../common/SortHeader';
import { codeBlock, emptyBox, input, muted, panel, secondaryButton } from '../../ops/styles';
import { OpsLoadError, OpsLoading } from './OpsStates';
import { PAGE_SIZES, sameTable, useDatabaseBrowser, type DatabaseBrowser } from './useDatabaseBrowser';

interface JsonCell {
  title: string;
  value: JsonValue;
}

const isJson = (v: JsonValue): boolean => v !== null && typeof v === 'object';

/** Database and table pickers, the search (applied on Enter) and a refresh. */
const DatabaseToolbar: React.FC<{ db: DatabaseBrowser; tables: readonly DatabaseTable[] }> = ({ db, tables }) => {
  const { t } = useLanguage();
  const groups: { id: DatabaseTable['db']; label: string }[] = [
    { id: 'opsflow', label: t('ops.db.opsflow', 'ops-workflow') },
    { id: 'ems_sim', label: t('ops.db.emsSim', 'ems-simulation') },
  ];
  const value = db.active ? `${db.active.db}:${db.active.table}` : '';
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select value={value} aria-label={t('ops.db.table', 'Table')} className={input}
        onChange={(e) => {
          const picked = tables.find((x) => `${x.db}:${x.table}` === e.target.value);
          if (picked) db.choose({ db: picked.db, table: picked.table });
        }}>
        {groups.map((g) => (
          <optgroup key={g.id} label={g.label}>
            {tables.filter((x) => x.db === g.id).map((x) => (
              <option key={x.table} value={`${x.db}:${x.table}`}>{x.table} ({x.row_count.toLocaleString()})</option>
            ))}
          </optgroup>
        ))}
      </select>
      <form onSubmit={(e) => { e.preventDefault(); db.applySearch(db.search); }}>
        <FindInput value={db.search} onChange={db.setSearch} onClear={() => db.applySearch('')}
          clearLabel={t('ops.db.clear', 'Clear the search')} placeholder={t('ops.db.search', 'Find in any column, then Enter')}
          className="w-64" />
      </form>
      <button type="button" onClick={db.reload} disabled={db.rows.loading} className={secondaryButton}
        title={t('ops.db.reload', 'Read the tables again')} aria-label={t('ops.db.reload', 'Read the tables again')}>
        <RotateCw className={`w-3.5 h-3.5 ${db.rows.loading ? 'animate-spin' : ''}`} />
      </button>
      {db.meta?.description && <span className={muted}>{db.meta.description}</span>}
    </div>
  );
};

/** One cell: JSON opens in a drawer, null is shown as such, long text is cut with a title. */
const Cell: React.FC<{ value: JsonValue; onJson: () => void }> = ({ value, onJson }) => {
  const { t } = useLanguage();
  if (isJson(value)) {
    return (
      <button type="button" onClick={onJson} className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline">
        <Eye className="w-3 h-3" />{t('ops.db.viewJson', 'View JSON')}
      </button>
    );
  }
  if (value === null) return <span className="text-slate-500 dark:text-slate-400 italic">null</span>;
  return <span title={String(value)}>{String(value)}</span>;
};

const RowsTable: React.FC<{ db: DatabaseBrowser; data: DatabaseRows; onJson: (cell: JsonCell) => void }> = ({ db, data, onJson }) => {
  const { t } = useLanguage();
  if (data.rows.length === 0) {
    return <div className={emptyBox}>{db.applied ? t('ops.db.noMatch', 'No row matches the search.') : t('ops.db.empty', 'This table is empty.')}</div>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-[11px]" aria-label={data.table}>
        <thead className="font-mono text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
          <tr>
            {data.columns.map((col) => <SortHeader key={col} field={col} label={col} sort={db.sort} onSort={db.sortBy} className="whitespace-nowrap" />)}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono text-slate-700 dark:text-slate-300">
          {data.rows.map((row, i) => (
            <tr key={`${db.offset + i}`}>
              {data.columns.map((col) => (
                <td key={col} className="px-3 py-1.5 max-w-xs truncate">
                  <Cell value={row[col] ?? null} onJson={() => onJson({ title: `${data.table} · ${col}`, value: row[col] })} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

const Pager: React.FC<{ db: DatabaseBrowser; total: number }> = ({ db, total }) => {
  const { t } = useLanguage();
  const last = Math.min(db.offset + db.pageSize, total);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className={`${muted} font-mono tabular-nums`}>{t('ops.db.range', { from: total ? db.offset + 1 : 0, to: last, total })}</span>
      <div className="flex items-center gap-2">
        <select value={db.pageSize} onChange={(e) => db.resize(Number(e.target.value))} className={input} aria-label={t('ops.db.pageSize', 'Rows per page')}>
          {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
        <button type="button" onClick={() => db.setOffset(Math.max(0, db.offset - db.pageSize))} disabled={db.offset === 0}
          className={secondaryButton} aria-label={t('ops.db.previous', 'Previous page')}>
          <ChevronLeft className="w-3.5 h-3.5" />
        </button>
        <button type="button" onClick={() => db.setOffset(db.offset + db.pageSize)} disabled={last >= total}
          className={secondaryButton} aria-label={t('ops.db.next', 'Next page')}>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

const DatabaseBrowserPanel: React.FC = () => {
  const { t } = useLanguage();
  const db = useDatabaseBrowser();
  const [json, setJson] = useState<JsonCell | null>(null);
  const data = db.rows.data && sameTable(db.rows.data, db.active) ? db.rows.data : null;
  return (
    <div className="space-y-3">
      <OpsLoadError error={db.tables.error || db.rows.error} />
      {!db.tables.data && db.tables.loading ? <OpsLoading /> : db.tables.data && (
        <div className={`${panel} p-3 space-y-3`}>
          <DatabaseToolbar db={db} tables={db.tables.data} />
          {db.tables.data.length === 0 && <div className={emptyBox}>{t('ops.db.noTables', 'ops-workflow found no database.')}</div>}
          {!data && db.rows.loading && <OpsLoading />}
          {data && <RowsTable db={db} data={data} onJson={setJson} />}
          {data && data.total > 0 && <Pager db={db} total={data.total} />}
        </div>
      )}
      <Drawer open={json !== null} onClose={() => setJson(null)} title={json?.title ?? ''}>
        <pre className={codeBlock}>{json ? JSON.stringify(json.value, null, 2) : ''}</pre>
      </Drawer>
    </div>
  );
};

/** The engine's and the simulator's SQLite tables, read only. Needs `ops.database`. */
export const DatabaseTab: React.FC = () => {
  const can = usePermissions();
  if (!can.readOpsDatabase) return <Navigate to={opsPath('dashboard')} replace />;
  return <DatabaseBrowserPanel />;
};
