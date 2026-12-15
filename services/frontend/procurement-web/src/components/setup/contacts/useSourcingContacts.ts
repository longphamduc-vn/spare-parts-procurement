import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { isSsoDataMode } from '../../../data/dataMode';
import { usePersistentState } from '../../../hooks/usePersistentState';
import { contactToApi, contactsApi, contactsFromApi } from '../../../services/contactsApi';
import { CONTACTS_KEY, DEFAULT_CONTACTS, EMPTY_CONTACTS, type ContactRole, type SourcingContact, type SourcingContacts } from '../../../utils/sourcing';
import { withContact, withoutContact } from './contactModel';

export interface ContactKey {
  role: ContactRole;
  contact: SourcingContact;
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * The Master Code and Purchaser contacts. Signed in, procurement-api's table is the only source
 * (an empty list included); signed out (tests, sample data) they stay in the browser.
 */
export function useSourcingContacts() {
  const { session, getToken } = useAuth();
  const server = isSsoDataMode() && !!session;
  const [local, setLocal] = usePersistentState<SourcingContacts>(CONTACTS_KEY, DEFAULT_CONTACTS);
  const [remote, setRemote] = useState<SourcingContacts>(EMPTY_CONTACTS);
  const [loading, setLoading] = useState(server);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const token = server ? getToken() : null;
    if (!token) return;
    setLoading(true);
    try {
      setRemote(contactsFromApi((await contactsApi.list(token)).items));
      setError(null);
    } catch (err) {
      setRemote(EMPTY_CONTACTS);
      setError(message(err));
    } finally {
      setLoading(false);
    }
  }, [server, getToken]);
  useEffect(() => void reload(), [reload]);

  /** Signed in: the server call, then a reload; signed out: the browser copy. An error text, or null. */
  const write = async (call: (token: string) => Promise<unknown>, offline: () => void): Promise<string | null> => {
    const token = server ? getToken() : null;
    if (!token) {
      offline();
      return null;
    }
    try {
      await call(token);
      await reload();
      return null;
    } catch (err) {
      return message(err);
    }
  };
  /** `replacing`: the row as it was opened. */
  const save = (role: ContactRole, contact: SourcingContact, replacing?: ContactKey) =>
    write(
      (token) => contactsApi.save(token, contactToApi(role, contact, replacing && { role: replacing.role, employeeId: replacing.contact.employeeId })),
      () => setLocal((all) => withContact(all, role, contact, replacing)),
    );
  const remove = (row: ContactKey) =>
    write((token) => contactsApi.remove(token, row.role, row.contact.employeeId), () => setLocal((all) => withoutContact(all, row)));
  return { contacts: server ? remote : local, loading, error, reload, save, remove };
}
