import { useEffect, useState } from 'react';
import { opsApi } from '../../../services/opsApi';
import type { DatabaseTable, OpsDatabase } from '../../../types/ops';
import { nextSort, type SortState } from '../../common/SortHeader';
import { useOpsLoad } from './useOpsLoad';

export const PAGE_SIZES = [25, 50, 100] as const;

export interface TableRef {
  db: OpsDatabase;
  table: string;
}

/** The table shown first: the engine's step runs, else its runs, else the first one. */
export function defaultTable(tables: readonly DatabaseTable[]): TableRef | null {
  const pick = tables.find((t) => t.db === 'opsflow' && t.table === 'step_runs')
    ?? tables.find((t) => t.db === 'opsflow' && t.table === 'runs')
    ?? tables[0];
  return pick ? { db: pick.db, table: pick.table } : null;
}

type Named = { db: string; table: string } | null | undefined;

export const sameTable = (a: Named, b: Named) => a?.db === b?.db && a?.table === b?.table;

/** The tables of both databases and one page of the chosen one; search, sort and paging run on the server. */
export function useDatabaseBrowser() {
  const [active, setActive] = useState<TableRef | null>(null);
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState('');
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0]);
  const [offset, setOffset] = useState(0);
  const [sort, setSort] = useState<SortState<string>>({ field: null, direction: 'desc' });
  const [reloads, setReloads] = useState(0);

  const tables = useOpsLoad((token) => opsApi.databaseTables(token), [reloads]);
  useEffect(() => {
    if (!active && tables.data) setActive(defaultTable(tables.data));
  }, [active, tables.data]);

  const rows = useOpsLoad(
    active
      ? (token) => opsApi.databaseRows(token, {
          ...active, limit: pageSize, offset, search: applied || undefined,
          order_by: sort.field ?? undefined, order_dir: sort.direction,
        })
      : null,
    [active?.db, active?.table, pageSize, offset, applied, sort.field, sort.direction, reloads],
  );

  const choose = (ref: TableRef) => {
    setActive(ref);
    setOffset(0);
    setSearch('');
    setApplied('');
    setSort({ field: null, direction: 'desc' });
  };
  const applySearch = (text: string) => {
    setSearch(text);
    setApplied(text.trim());
    setOffset(0);
  };
  const sortBy = (field: string) => {
    setSort((s) => nextSort(s, field, true));
    setOffset(0);
  };
  const resize = (size: number) => {
    setPageSize(size);
    setOffset(0);
  };
  const meta = tables.data?.find((t) => sameTable(t, active));

  return {
    tables, rows, active, meta, search, setSearch, applied, applySearch, sort, sortBy,
    pageSize, resize, offset, setOffset, choose, reload: () => setReloads((n) => n + 1),
  };
}

export type DatabaseBrowser = ReturnType<typeof useDatabaseBrowser>;
