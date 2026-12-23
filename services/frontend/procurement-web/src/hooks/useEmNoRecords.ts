import { useCallback } from 'react';
import { usePersistentState } from './usePersistentState';
import { offlineData } from '../data/offlineData';
import type { EmNoRecord } from '../types';

/** Equipment (EM No) master records kept in the browser, replaced as a whole from procurement-api. */
export function useEmNoRecords() {
  const [emNoList, setEmNoList] = usePersistentState<EmNoRecord[]>('ops_procurement_em_no_list_v2', () => offlineData().emNos);
  const replaceEmNoList = useCallback((records: EmNoRecord[]) => setEmNoList(records), [setEmNoList]);
  return { emNoList, replaceEmNoList };
}
