import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PersonnelMember } from '../types';
import { usePersonnelStore } from './usePersonnelStore';

const kept: PersonnelMember = { id: 'per-1', employeeId: 'VH900001', name: 'Kept In Browser', role: 'REQUESTOR', team: 'T1' } as PersonnelMember;
const list = vi.fn();
const bulk = vi.fn();

// The browser's list holds someone from before; the server is the source once signed in.
vi.mock('./usePersistentState', async () => {
  const { useState } = await import('react');
  return { usePersistentState: () => { const [v, set] = useState([kept]); return [v, set, () => undefined]; } };
});
vi.mock('../services/procurementApi', async (orig) => ({
  ...(await orig<typeof import('../services/procurementApi')>()),
  personnelApi: { list: (...a: unknown[]) => list(...a), bulk: (...a: unknown[]) => bulk(...a) },
}));

const getToken = () => 'tok';

describe('usePersonnelStore', () => {
  it('signed in, shows the server list even when it is empty', async () => {
    list.mockResolvedValue({ personnel: [] });
    const { result } = renderHook(() => usePersonnelStore(getToken, 'user1'));
    await waitFor(() => expect(list).toHaveBeenCalled());
    expect(result.current.personnelSource).toBe('server');
    expect(result.current.personnelList).toEqual([]);
  });

  it('signed out, uses the list kept in the browser', () => {
    const { result } = renderHook(() => usePersonnelStore(getToken, null));
    expect(result.current.personnelSource).toBe('local');
    expect(result.current.personnelList).toEqual([kept]);
  });

  it("saves the browser's earlier list to an empty server on request", async () => {
    list.mockResolvedValue({ personnel: [] });
    bulk.mockResolvedValue({ created: ['VH900001'], skipped: [] });
    const { result } = renderHook(() => usePersonnelStore(getToken, 'user1'));
    let res = { created: 0, skipped: 0 };
    await act(async () => {
      res = await result.current.uploadLocalPersonnel();
    });
    expect(bulk).toHaveBeenCalledWith('tok', [expect.objectContaining({ employee_no: 'VH900001' })]);
    expect(res).toEqual({ created: 1, skipped: 0 });
  });
});
