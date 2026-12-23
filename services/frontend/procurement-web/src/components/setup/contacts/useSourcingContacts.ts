import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { usePersistentState } from '../../../hooks/usePersistentState';
import { contactsApi, contactsFromApi } from '../../../services/contactsApi';
import { ApiError } from '../../../services/procurementApi';
import { CONTACTS_KEY, DEFAULT_CONTACTS, EMPTY_CONTACTS, type ContactRole, type SourcingContact, type SourcingContacts } from '../../../utils/sourcing';
import { withContact, withoutContact } from './contactModel';

export interface ContactKey {
  role: ContactRole;
  contact: SourcingContact;
}

/** One contact to save under `role`, in place of `replacing` (the row as it was, if any). */
export interface ContactSave {
  role: ContactRole;
  contact: SourcingContact;
  replacing?: ContactKey;
}

const saveOne = (token: string, { role, contact, replacing }: ContactSave) =>
  contactsApi.save(token, role, contact, replacing && { role: replacing.role, employeeId: replacing.contact.employeeId });

const describe = (err: unknown) => (err instanceof ApiError ? err.detail : err instanceof Error ? err.message : String(err));

/** Saves each contact; throws the failures together ("E7: why; E8: why"), the others stay saved. */
export async function saveAll(token: string, items: readonly ContactSave[]): Promise<void> {
  const failed: string[] = [];
  for (const item of items) {
    try {
      await saveOne(token, item);
    } catch (err) {
      failed.push(`${item.contact.employeeId}: ${describe(err)}`);
    }
  }
  if (failed.length) throw new Error(failed.join('; '));
}

/** The server's contact list, read again whenever the signed-in user changes. */
function useServerContacts(signedInAs: string | null, getToken: () => string | null) {
  const [remote, setRemote] = useState<SourcingContacts>(EMPTY_CONTACTS);
  const [loading, setLoading] = useState(signedInAs !== null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const token = getToken();
    if (!token) return;
    setLoading(true);
    try {
      setRemote(contactsFromApi((await contactsApi.list(token)).items));
      setError(null);
    } catch (err) {
      setError(describe(err));
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  useEffect(() => {
    if (signedInAs) void reload();
  }, [signedInAs, reload]);
  return { remote, loading, error, reload };
}

/**
 * The Master Code and Purchaser contacts (people with those tasks). Same loading pattern as People (usePersonnelStore):
 * signed in, procurement-api's table is the only source (empty included); signed out (tests,
 * sample data) they stay in the browser. Changes always re-read the server list in `finally`.
 */
export function useSourcingContacts() {
  const { session, getToken } = useAuth();
  const signedInAs = session ? (session.user?.employee_number ?? 'signed-in') : null;
  const server = signedInAs !== null;
  const serverRef = useRef(server);
  serverRef.current = server;

  const [local, setLocal] = usePersistentState<SourcingContacts>(CONTACTS_KEY, DEFAULT_CONTACTS);
  const { remote, loading, error, reload } = useServerContacts(signedInAs, getToken);

  /** Server mode: run the call, then re-read the list (also after a failure). */
  const write = useCallback(
    async (call: (token: string) => Promise<unknown>, offline: () => void): Promise<string | null> => {
      if (!serverRef.current) {
        offline();
        return null;
      }
      const token = getToken();
      if (!token) return 'Not signed in to procurement-api.';
      try {
        await call(token);
        return null;
      } catch (err) {
        return describe(err);
      } finally {
        await reload();
      }
    },
    [getToken, reload],
  );

  /** `replacing`: the row as it was opened. */
  const save = useCallback(
    (role: ContactRole, contact: SourcingContact, replacing?: ContactKey) =>
      write(
        (token) => saveOne(token, { role, contact, replacing }),
        () => setLocal((all) => withContact(all, role, contact, replacing)),
      ),
    [write, setLocal],
  );
  const remove = useCallback(
    (row: ContactKey) =>
      write((token) => contactsApi.remove(token, row.role, row.contact.employeeId), () => setLocal((all) => withoutContact(all, row))),
    [write, setLocal],
  );
  /** Several contacts (Add from EMS, Import) and one reload; an error text, or null. */
  const saveMany = useCallback(
    (items: readonly ContactSave[]) =>
      write((token) => saveAll(token, items), () => setLocal((all) => items.reduce((acc, i) => withContact(acc, i.role, i.contact, i.replacing), all))),
    [write, setLocal],
  );
  return { contacts: server ? remote : local, loading, error, reload, save, saveMany, remove };
}
