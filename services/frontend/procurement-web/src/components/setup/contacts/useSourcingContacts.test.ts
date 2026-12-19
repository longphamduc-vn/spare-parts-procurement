import { describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useSourcingContacts } from './useSourcingContacts';

// One object, as the real context keeps getToken stable across renders.
const auth = { session: { token: 't' }, getToken: () => 't' };
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../../../data/dataMode', () => ({ isSsoDataMode: () => true, storageKey: (k: string) => k }));
vi.mock('../../../hooks/usePersistentState', async () => {
  const { useState } = await import('react');
  return { usePersistentState: <T,>(_key: string, value: T) => [...useState(value), () => undefined] };
});
const rows = [{
  employee_no: 'E7', name: 'Pat', email: 'pat@example.com', job_title: '', ems_person_id: '7', duties: ['QUOTE'], contact_email: '', contact_cc: '', is_active: true, updated_at: '',
}];
const save = vi.fn(async (..._a: unknown[]) => rows[0]);
const list = vi.fn(async () => ({ items: rows }));
vi.mock('../../../services/contactsApi', async (orig) => ({
  ...(await orig<typeof import('../../../services/contactsApi')>()),
  contactsApi: { list: () => list(), save: (...a: unknown[]) => save(...a), remove: vi.fn() },
}));

describe('useSourcingContacts', () => {
  it('signed in, reads the server table and saves there, naming the row it replaces', async () => {
    const { result } = renderHook(() => useSourcingContacts());
    await waitFor(() => expect(result.current.contacts.PURCHASER.map((c) => c.name)).toEqual(['Pat']));
    const pat = result.current.contacts.PURCHASER[0];
    let failed: string | null = 'not run';
    await act(async () => {
      failed = await result.current.save('MASTER_CODE', pat, { role: 'PURCHASER', contact: pat });
    });
    expect(failed).toBeNull();
    expect(save).toHaveBeenCalledWith('t', 'MASTER_CODE', expect.objectContaining({ employeeId: 'E7' }), { role: 'PURCHASER', employeeId: 'E7' });
  });

  it('saves several contacts, names the ones refused and reads the list once after', async () => {
    const { result } = renderHook(() => useSourcingContacts());
    await waitFor(() => expect(result.current.contacts.PURCHASER).toHaveLength(1));
    const pat = result.current.contacts.PURCHASER[0];
    save.mockClear();
    list.mockClear();
    save.mockResolvedValueOnce(rows[0]).mockRejectedValueOnce(new Error('outside the company'));
    let failed: string | null = null;
    await act(async () => {
      failed = await result.current.saveMany([
        { role: 'MASTER_CODE', contact: pat },
        { role: 'PURCHASER', contact: { ...pat, employeeId: 'E8' } },
      ]);
    });
    expect(failed).toBe('E8: outside the company');
    expect(save).toHaveBeenCalledTimes(2);
    expect(list).toHaveBeenCalledTimes(1);
  });
});
