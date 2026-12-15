import { useMemo } from 'react';
import { usePersistentState } from '../../../hooks/usePersistentState';
import { useProcurementData } from '../../../context/ProcurementContext';
import { signatureHtml, type CompanySignature, type PersonSignature } from '../../../utils/mailHtml';

export const SIGNATURE_KEY = 'ops_procurement_mail_signature';

/** Saved on the server as `mail-signature`: the company part and what each sender typed over. */
export interface SignatureSettings {
  company: CompanySignature;
  people: Record<string, Partial<PersonSignature>>;
}

const EMPTY: SignatureSettings = { company: { company: '', address: '', notice: '' }, people: {} };

/**
 * The signature of the signed-in user: name, team, phone and e-mail from People unless the
 * user typed their own, then the company part set once for everyone.
 */
export function useMailSignature() {
  const { currentUser, personnelList } = useProcurementData();
  const [settings, setSettings] = usePersistentState<SignatureSettings>(SIGNATURE_KEY, EMPTY);
  const id = currentUser.employeeId;
  const fromPeople = useMemo<PersonSignature>(() => {
    const me = personnelList.find((p) => p.employeeId === id);
    return { name: me?.name || currentUser.name, team: me?.team || currentUser.teamLabel, phone: me?.phone ?? '', email: me?.email ?? '' };
  }, [personnelList, id, currentUser.name, currentUser.teamLabel]);
  const company = { ...EMPTY.company, ...settings.company };
  const own = settings.people?.[id] ?? {};
  const person: PersonSignature = { ...fromPeople, ...Object.fromEntries(Object.entries(own).filter(([, v]) => v !== undefined && v !== '')) };

  const setPerson = (field: keyof PersonSignature, value: string) =>
    setSettings((prev) => ({ ...EMPTY, ...prev, people: { ...prev.people, [id]: { ...prev.people?.[id], [field]: value } } }));
  const setCompany = (field: keyof CompanySignature, value: string) =>
    setSettings((prev) => ({ ...EMPTY, ...prev, company: { ...EMPTY.company, ...prev.company, [field]: value } }));

  return { person, fromPeople, company, setPerson, setCompany, html: signatureHtml(person, company) };
}
