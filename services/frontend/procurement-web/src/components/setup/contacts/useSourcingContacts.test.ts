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
const rows = [{ role: 'PURCHASER', employee_no: 'E7', name: 'Pat', email: 'pat@example.corp', cc: '', scope: [], active: true, ems_person_id: '7' }];
const save = vi.fn(async () => rows[0]);
vi.mock('../../../services/contactsApi', async (orig) => ({
  ...(await orig<typeof import('../../../services/contactsApi')>()),
  contactsApi: { list: vi.fn(async () => ({ items: rows })), save: (...a: unknown[]) => save(...(a as [])), remove: vi.fn() },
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
    expect(save).toHaveBeenCalledWith('t', expect.objectContaining({ role: 'MASTER_CODE', employee_no: 'E7', replacing: 'PURCHASER/E7' }));
  });
});
