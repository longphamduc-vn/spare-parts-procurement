import { useEffect, useState } from 'react';
import { opsClient } from '../api/client';
import type { DatabaseQueryResult, DatabaseTableMeta } from '../types';

/** The tables of both databases and one page of the chosen table (search, sort, paging). */
export function useDatabaseBrowser() {
  const [tables, setTables] = useState<DatabaseTableMeta[]>([]);
  const [selectedDb, setSelectedDb] = useState<'all' | 'opsflow' | 'ems_sim'>('all');
  const [activeTable, setActiveTable] = useState<{ db: string; table: string } | null>(null);

  const [queryResult, setQueryResult] = useState<DatabaseQueryResult | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [tableLoading, setTableLoading] = useState<boolean>(false);
  const [search, setSearch] = useState<string>('');
  const [pageSize, setPageSize] = useState<number>(25);
  const [pageOffset, setPageOffset] = useState<number>(0);
  const [orderBy, setOrderBy] = useState<string>('');
  const [orderDir, setOrderDir] = useState<'asc' | 'desc'>('desc');

  // Load all table metadata
  const loadTables = async () => {
    setLoading(true);
    try {
      const data = await opsClient.listDatabaseTables();
      setTables(data);
      if (data.length > 0 && !activeTable) {
        // Default to step_runs or runs if available
        const defaultTable =
          data.find((t) => t.table === 'step_runs') ||
          data.find((t) => t.table === 'runs') ||
          data[0];
        setActiveTable({ db: defaultTable.db, table: defaultTable.table });
      }
    } catch (err) {
      console.error('Failed to load database tables:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTables();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- read once on open

  // Fetch table data when active table, pagination, or search changes
  const loadTableData = async () => {
    if (!activeTable) return;
    setTableLoading(true);
    try {
      const res = await opsClient.queryDatabaseTable({
        db: activeTable.db,
        table: activeTable.table,
        limit: pageSize,
        offset: pageOffset,
        search: search.trim() || undefined,
        order_by: orderBy || undefined,
        order_dir: orderDir,
      });
      setQueryResult(res);
    } catch (err) {
      console.error('Failed to query database table:', err);
    } finally {
      setTableLoading(false);
    }
  };

  useEffect(() => {
    if (activeTable) {
      loadTableData();
    }
  }, [activeTable, pageOffset, pageSize, orderBy, orderDir]); // eslint-disable-line react-hooks/exhaustive-deps -- search runs on submit only

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPageOffset(0);
    loadTableData();
  };

  const handleSelectTable = (db: string, table: string) => {
    setActiveTable({ db, table });
    setPageOffset(0);
    setSearch('');
    setOrderBy('');
  };

  const filteredTables = tables.filter((t) => {
    if (selectedDb === 'all') return true;
    return t.db === selectedDb;
  });

  const activeMeta = tables.find(
    (t) => t.db === activeTable?.db && t.table === activeTable?.table
  );

  const totalPages = queryResult ? Math.ceil(queryResult.total / pageSize) : 1;
  const currentPage = Math.floor(pageOffset / pageSize) + 1;

  return {
    tables, selectedDb, setSelectedDb, activeTable, queryResult, loading, tableLoading, search, setSearch,
    pageSize, setPageSize, pageOffset, setPageOffset, orderBy, setOrderBy, orderDir, setOrderDir,
    loadTables, loadTableData, handleSearchSubmit, handleSelectTable, filteredTables, activeMeta, totalPages, currentPage,
  };
}
