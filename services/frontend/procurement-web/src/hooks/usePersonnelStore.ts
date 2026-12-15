import { useCallback, useEffect, useRef, useState } from 'react';
import { usePersistentState } from './usePersistentState';
import { offlineData } from '../data/offlineData';
import { ApiError, personnelApi } from '../services/procurementApi';
import { fromApi, toApi } from '../services/personnelSync';
import type { PersonnelMember } from '../types';

/**
 * People (engineers, LEC reviewers, leaders). Signed in, procurement-api's list is the only one,
 * empty included: an earlier copy kept in the browser once showed people already deleted from the
 * database. Signed out (and in tests) the list kept in the browser is used. Changes go to the source.
 */
export function usePersonnelStore(getToken: () => string | null, signedInAs: string | null) {
  const [browserList, setBrowserList] = usePersistentState<PersonnelMember[]>('ops_procurement_personnel_list_v3', () => offlineData().personnel);
  const [serverList, setServerList] = useState<PersonnelMember[]>([]);
  const [personnelError, setPersonnelError] = useState<string | null>(null);
  const personnelSource: 'server' | 'local' = signedInAs ? 'server' : 'local';
  const personnelList = signedInAs ? serverList : browserList;
  const personnelSourceRef = useRef(personnelSource);
  personnelSourceRef.current = personnelSource;
  const browserListRef = useRef(browserList);
  browserListRef.current = browserList;

  const reloadPersonnel = useCallback(async () => {
    const token = getToken();
    if (!token) return;
    try {
      const res = await personnelApi.list(token);
      setServerList(res.personnel.map(fromApi));
      setPersonnelError(null);
    } catch (err) {
      setPersonnelError(err instanceof ApiError ? err.detail : String(err));
    }
  }, [getToken]);

  useEffect(() => {
    if (signedInAs) void reloadPersonnel();
  }, [signedInAs, reloadPersonnel]);

  /** Server mode: run the call, then re-read the list (also after a failure, then rethrow). */
  const onServer = useCallback(async (call: (token: string) => Promise<unknown>) => {
    const token = getToken();
    if (!token) throw new ApiError(401, 'SESSION_INVALID', 'Not signed in to procurement-api.');
    try {
      await call(token);
    } finally {
      await reloadPersonnel();
    }
  }, [getToken, reloadPersonnel]);

  const addPersonnel = useCallback(async (member: Omit<PersonnelMember, 'id'>) => {
    if (personnelSourceRef.current === 'server') {
      await onServer((token) => personnelApi.create(token, toApi(member)));
      return;
    }
    const newMember: PersonnelMember = { ...member, id: `per-${Date.now()}` };
    setBrowserList(prev => [newMember, ...prev]);
  }, [onServer, setBrowserList]);

  const updatePersonnel = useCallback(async (id: string, member: Partial<PersonnelMember>) => {
    if (personnelSourceRef.current === 'server') {
      // The employee number is the key on the server: it is not changed by an update.
      const { employeeId: _key, ...patch } = member;
      await onServer((token) => personnelApi.update(token, id, toApi(patch)));
      return;
    }
    setBrowserList(prev => prev.map(p => p.id === id ? { ...p, ...member } : p));
  }, [onServer, setBrowserList]);

  const deletePersonnel = useCallback(async (id: string) => {
    if (personnelSourceRef.current === 'server') {
      await onServer((token) => personnelApi.remove(token, id));
      return;
    }
    setBrowserList(prev => prev.filter(p => p.id !== id));
  }, [onServer, setBrowserList]);

  const importPersonnelFromExcel = useCallback(async (members: Omit<PersonnelMember, 'id'>[]) => {
    if (personnelSourceRef.current === 'server') {
      await onServer((token) => personnelApi.bulk(token, members.map((m) => toApi(m))));
      return;
    }
    setBrowserList(prev => {
      const existingEmpIds = new Set(prev.map(p => p.employeeId.toUpperCase()));
      const newItems: PersonnelMember[] = [];
      members.forEach((m, idx) => {
        if (!existingEmpIds.has(m.employeeId.toUpperCase())) {
          existingEmpIds.add(m.employeeId.toUpperCase());
          newItems.push({ ...m, id: `per-imp-${Date.now()}-${idx}` });
        }
      });
      return [...newItems, ...prev];
    });
  }, [onServer, setBrowserList]);

  /** Saves the list kept in this browser (from before sign-in) to the server. */
  const uploadLocalPersonnel = useCallback(async () => {
    let result = { created: 0, skipped: 0 };
    if (!browserListRef.current.length) return result;
    await onServer(async (token) => {
      const res = await personnelApi.bulk(token, browserListRef.current.map((p) => toApi(p)));
      result = { created: res.created.length, skipped: res.skipped.length };
    });
    return result;
  }, [onServer]);

  return {
    personnelList, personnelSource, personnelError, reloadPersonnel, addPersonnel, updatePersonnel,
    deletePersonnel, importPersonnelFromExcel, uploadLocalPersonnel,
  };
}
