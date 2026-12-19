import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { useLanguage } from '../../../context/LanguageContext';
import { contactsApi, contactsFromApi, type ApiContact } from '../../../services/contactsApi';
import { ApiError } from '../../../services/procurementApi';
import { useRowSelection } from '../organisation/useRowSelection';
import {
  EMPTY_DRAFT, bodyOf, changeCount, chipCounts, contactLines, matchesChip, matchesFind, problemOf, withDeleted, withEdit,
  type ContactChip, type ContactValues, type ContactsDraft,
} from './contactsDraft';
import { saveAll, type ContactSave } from './useSourcingContacts';

const describe = (err: unknown): string => (err instanceof ApiError ? `${err.detail} (${err.code})` : err instanceof Error ? err.message : String(err));

/** The server's contacts (people with a task); signed out there are none. */
function useContactList() {
  const { getToken } = useAuth();
  const [items, setItems] = useState<ApiContact[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    const token = getToken();
    if (!token) return;
    setLoading(true);
    try {
      setItems((await contactsApi.list(token)).items);
      setLoadError(null);
    } catch (err) {
      setLoadError(describe(err));
    } finally {
      setLoading(false);
    }
  }, [getToken]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { items, loading, loadError, reload };
}

/** Sends the changed lines one by one; the errors by employee number (the others stay saved). */
async function sendDraft(token: string, items: readonly ApiContact[], draft: ContactsDraft): Promise<Map<string, string>> {
  const errors = new Map<string, string>();
  for (const c of items) {
    const key = c.employee_no;
    const edit = draft.edits.get(key);
    if (!draft.deleted.has(key) && !edit) continue;
    try {
      if (draft.deleted.has(key)) await contactsApi.delete(token, key);
      else if (edit) await contactsApi.put(token, key, bodyOf(c, edit));
    } catch (err) {
      errors.set(key, describe(err));
    }
  }
  return errors;
}

/** The draft kept only for the lines that failed. */
const keptFor = (draft: ContactsDraft, failed: ReadonlyMap<string, string>): ContactsDraft => ({
  edits: new Map([...draft.edits].filter(([k]) => failed.has(k))),
  deleted: new Set([...draft.deleted].filter((k) => failed.has(k))),
});

interface SaveInput {
  items: readonly ApiContact[];
  draft: ContactsDraft;
  setDraft: (d: ContactsDraft) => void;
  reload: () => Promise<void>;
}

/** Save (the changed lines) and saveMany (Add from EMS, Import), with the errors by line. */
function useContactsSave({ items, draft, setDraft, reload }: SaveInput) {
  const { t } = useLanguage();
  const { getToken } = useAuth();
  const [errors, setErrors] = useState<ReadonlyMap<string, string>>(new Map());
  const [saving, setSaving] = useState(false);

  /** True when every change was saved. A line that cannot be sent is marked and nothing is sent. */
  const save = async (): Promise<boolean> => {
    const token = getToken();
    if (!token) return false;
    const invalid = new Map([...draft.edits].filter(([k]) => !draft.deleted.has(k)).flatMap(([k, v]) => {
      const problem = problemOf(v);
      return problem ? [[k, t(problem)] as const] : [];
    }));
    if (invalid.size) return setErrors(invalid), false;
    setSaving(true);
    const failed = await sendDraft(token, items, draft);
    await reload();
    setDraft(keptFor(draft, failed));
    setErrors(failed);
    setSaving(false);
    return failed.size === 0;
  };

  /** Add from EMS and Import: an error text, or null. A contact without an e-mail is refused first. */
  const saveMany = async (list: readonly ContactSave[]): Promise<string | null> => {
    const noMail = list.filter((i) => !i.contact.email).map((i) => i.contact.employeeId);
    if (noMail.length) return t('sourcing.setup.ems.noEmail', { people: noMail.join(', ') });
    const token = getToken();
    if (!token) return t('sourcing.setup.edit.signedOut');
    try {
      await saveAll(token, list);
      return null;
    } catch (err) {
      return describe(err);
    } finally {
      await reload();
    }
  };
  return { save, saveMany, saving, errors, clearErrors: () => setErrors(new Map()) };
}

/**
 * Settings › Contacts: tasks, contact addresses and active edited in place; deletions
 * too. Save sends every changed line, then reads the list again.
 */
export function useContactsEditor() {
  const { items, loading, loadError, reload } = useContactList();
  const [draft, setDraft] = useState<ContactsDraft>(EMPTY_DRAFT);
  const saving = useContactsSave({ items, draft, setDraft, reload });
  const [find, setFind] = useState('');
  const [chip, setChip] = useState<ContactChip>('all');

  const all = useMemo(() => contactLines(items, draft), [items, draft]);
  const found = useMemo(() => all.filter((l) => matchesFind(l, find)), [all, find]);
  const rows = useMemo(() => found.filter((l) => matchesChip(l, chip)), [found, chip]);
  const selection = useRowSelection(useMemo(() => rows.map((l) => l.key), [rows]));
  const contacts = useMemo(() => contactsFromApi(items), [items]);

  const update = (key: string, patch: Partial<ContactValues>) => {
    const contact = items.find((c) => c.employee_no === key);
    if (contact) setDraft((d) => withEdit(d, contact, patch));
  };
  const remove = (keys: readonly string[]) => setDraft((d) => withDeleted(d, keys, true));
  const restore = (key: string) => setDraft((d) => withDeleted(d, [key], false));
  const discard = () => (setDraft(EMPTY_DRAFT), saving.clearErrors());

  return {
    rows, total: all.length, counts: chipCounts(found), find, setFind, chip, setChip, reset: () => (setFind(''), setChip('all')),
    selection, update, remove, restore, discard, save: saving.save, saving: saving.saving, changes: changeCount(draft), errors: saving.errors,
    contacts, saveMany: saving.saveMany, loading, loadError, reload,
  };
}

export type ContactsEditor = ReturnType<typeof useContactsEditor>;
