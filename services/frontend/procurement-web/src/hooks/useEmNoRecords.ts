import { useCallback } from 'react';
import { usePersistentState } from './usePersistentState';
import { offlineData } from '../data/offlineData';
import type { EmNoRecord } from '../types';

/** Equipment (EM No) master records kept in the browser, with add / edit / delete / import (v2: shop, group line, team). */
export function useEmNoRecords() {
  const [emNoList, setEmNoList] = usePersistentState<EmNoRecord[]>('ops_procurement_em_no_list_v2', () => offlineData().emNos);

  const addEmNo = useCallback((record: Omit<EmNoRecord, 'id'>) => {
    setEmNoList((prev) => [{ ...record, id: `em-${Date.now()}` }, ...prev]);
  }, [setEmNoList]);

  const updateEmNo = useCallback((id: string, record: Partial<EmNoRecord>) => {
    setEmNoList((prev) => prev.map((item) => (item.id === id ? { ...item, ...record } : item)));
  }, [setEmNoList]);

  const replaceEmNoList = useCallback((records: EmNoRecord[]) => setEmNoList(records), [setEmNoList]);

  const deleteEmNo = useCallback((id: string) => {
    setEmNoList((prev) => prev.filter((item) => item.id !== id));
  }, [setEmNoList]);

  /** Adds the records whose EM No is not listed yet (case-insensitive); the others are skipped. */
  const importEmNoRecords = useCallback((records: Omit<EmNoRecord, 'id'>[]) => {
    setEmNoList((prev) => {
      const known = new Set(prev.map((item) => item.emNo.toUpperCase()));
      const added: EmNoRecord[] = [];
      records.forEach((r, idx) => {
        const key = r.emNo.toUpperCase();
        if (known.has(key)) return;
        known.add(key);
        added.push({ ...r, id: `em-imp-${Date.now()}-${idx}` });
      });
      return [...added, ...prev];
    });
  }, [setEmNoList]);

  return { emNoList, addEmNo, updateEmNo, replaceEmNoList, deleteEmNo, importEmNoRecords };
}
