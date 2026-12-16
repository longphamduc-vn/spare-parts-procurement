import { useMemo, useState } from 'react';
import { useLanguage } from '../../../context/LanguageContext';
import { useToast } from '../../common/Toast';
import type { ContactRole, SourcingContact } from '../../../utils/sourcing';
import { chipCounts, contactRows, matchesChip, matchesFind, splitList, type ContactChip, type ContactRow } from './contactModel';
import { useSourcingContacts, type ContactSave } from './useSourcingContacts';
import { usePersonLookup } from './usePersonLookup';

export interface ContactDraft {
  role: ContactRole;
  employeeId: string;
  /** Blank: from People, else from the EMS directory. */
  name: string;
  email: string;
  cc: string;
  /** Catalog groups, "a; b"; blank: every group. */
  scope: string;
  active: boolean;
  handlesQuote: boolean;
}

export const ROLE_LABEL: Record<ContactRole, string> = { MASTER_CODE: 'Master Code', PURCHASER: 'Purchaser' };
const EMAIL = /^[^@\s]+@[^@\s]+$/;

export const draftOf = (row?: ContactRow, role: ContactRole = 'PURCHASER'): ContactDraft => ({
  role: row?.role ?? role,
  employeeId: row?.contact.employeeId ?? '',
  name: row?.contact.name ?? '',
  email: row?.contact.email ?? '',
  cc: row?.contact.cc ?? '',
  scope: row?.contact.scope.join('; ') ?? '',
  active: row?.contact.active ?? true,
  handlesQuote: row?.contact.handlesQuote ?? false,
});

/** The contacts, the find and chip filters, the row open in the drawer, and saving one. */
export function useContacts() {
  const { t } = useLanguage();
  const notify = useToast();
  const lookup = usePersonLookup();
  const store = useSourcingContacts();
  const { contacts } = store;
  const [find, setFind] = useState('');
  const [chip, setChip] = useState<ContactChip>('all');
  // undefined: closed; null: a new contact; else the id of the row open.
  const [open, setOpen] = useState<string | null | undefined>(undefined);
  const all = useMemo(() => contactRows(contacts), [contacts]);
  const found = useMemo(() => all.filter((r) => matchesFind(r, find)), [all, find]);
  const rows = useMemo(() => found.filter((r) => matchesChip(r, chip)), [found, chip]);
  const current = open ? all.find((r) => r.id === open) : undefined;

  /** An error text, or null when saved. Blank name and e-mail come from People, else from EMS. */
  const save = async (d: ContactDraft): Promise<string | null> => {
    const no = d.employeeId.trim().toUpperCase();
    const same = current?.role === d.role && current.contact.employeeId === no;
    if ((contacts[d.role] ?? []).some((c) => c.employeeId === no) && !same) return t('sourcing.setup.duplicate', { no, role: ROLE_LABEL[d.role] });
    const { person, ems } = await lookup(no);
    const name = d.name.trim() || person?.name || ems?.name || '';
    const email = splitList(d.email).join(';') || person?.email || ems?.email || '';
    if (!name) return t('sourcing.notInPeople', { no });
    if (!email) return t('sourcing.emailNeeded');
    if (!splitList(email).every((e) => EMAIL.test(e))) return t('sourcing.badEmail');
    // No EMS answer (signed out): keep the EMS ID the same person had.
    const kept = current?.contact.employeeId === no ? current.contact.emsPersonId : undefined;
    const contact: SourcingContact = {
      employeeId: no,
      name,
      email,
      cc: splitList(d.cc).join(';') || undefined,
      scope: splitList(d.scope),
      active: d.active,
      emsPersonId: ems?.ems_person_id || kept,
      handlesQuote: d.role === 'PURCHASER' ? d.handlesQuote : undefined,
    };
    const failed = await store.save(d.role, contact, current);
    if (!failed && !contact.emsPersonId) notify(t('sourcing.noEmsId', { people: no }), { tone: 'warning' });
    return failed;
  };
  const remove = async () => (current ? store.remove(current) : null);
  const reset = () => (setFind(''), setChip('all'));
  /** Add from EMS and Import: an error text, or null. A contact without an e-mail is refused first. */
  const saveMany = async (items: readonly ContactSave[]): Promise<string | null> => {
    const noMail = items.filter((i) => !i.contact.email).map((i) => i.contact.employeeId);
    return noMail.length ? t('sourcing.setup.ems.noEmail', { people: noMail.join(', ') }) : store.saveMany(items);
  };
  return {
    all, rows, counts: chipCounts(found), find, setFind, chip, setChip, reset, open, setOpen, current, save, saveMany, remove,
    contacts, loading: store.loading, loadError: store.error, reload: store.reload,
  };
}
