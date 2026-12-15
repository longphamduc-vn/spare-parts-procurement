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

// The usual confidentiality notice (Vietnamese, then English); it names no one, so it is the default.
export const DEFAULT_NOTICE = [
  'Tin nhắn và các tệp đính kèm ở trên có thể chứa thông tin bảo mật và chúng chỉ được xem hoặc sử dụng bởi người nhận và người tham khảo được chỉ định trong tin nhắn. Nếu tin nhắn trên bị gửi nhầm đến bạn, vui lòng liên hệ ngay với người gửi để thông báo sự nhầm lẫn và xóa tất cả tin nhắn gốc cũng như bản sao của nó. Nghiêm cấm xem, sử dụng, công khai và/hoặc chia sẻ trái phép một phần hoặc toàn bộ tin nhắn trên.',
  'The above message and its attachments may contain confidential information, and they are intended to be viewed or used by only the individuals specified in the message. If you have received the above message in an error from the sender, please contact the sender immediately to notify the error and delete all of the message and its copies. It is prohibited to view, use, make public and/or distribute part or whole of the above message without written permission.',
].join('\n\n');

const EMPTY: SignatureSettings = { company: { company: '', address: '', notice: DEFAULT_NOTICE }, people: {} };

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
  // A blank notice (also one saved before the default existed) is the usual one: company mail always carries it.
  const company = { ...EMPTY.company, ...settings.company, notice: settings.company?.notice?.trim() || DEFAULT_NOTICE };
  const own = settings.people?.[id] ?? {};
  const person: PersonSignature = { ...fromPeople, ...Object.fromEntries(Object.entries(own).filter(([, v]) => v !== undefined && v !== '')) };

  const setPerson = (field: keyof PersonSignature, value: string) =>
    setSettings((prev) => ({ ...EMPTY, ...prev, people: { ...prev.people, [id]: { ...prev.people?.[id], [field]: value } } }));
  const setCompany = (field: keyof CompanySignature, value: string) =>
    setSettings((prev) => ({ ...EMPTY, ...prev, company: { ...EMPTY.company, ...prev.company, [field]: value } }));

  return { person, fromPeople, company, setPerson, setCompany, html: signatureHtml(person, company) };
}
