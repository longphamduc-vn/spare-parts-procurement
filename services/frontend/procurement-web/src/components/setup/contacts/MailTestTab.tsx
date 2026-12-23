import React, { useState } from 'react';
import { Loader2, Send } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useLanguage } from '../../../context/LanguageContext';
import { isSsoDataMode } from '../../../data/dataMode';
import { mailApi } from '../../../services/mailApi';
import { inputClass, labelClass } from '../../common/Drawer';
import { listMail, type ListMail, type MailKind } from '../../../utils/sourcing';
import { MAIL_KINDS, SAMPLE_CONTACT, SAMPLE_GROUPS } from './mailSample';
import { MailPreview } from './MailPreview';
import { useMailTemplates } from './MailTemplates';
import { useMailSignature } from './useMailSignature';

const EMAIL = /^[^@\s]+@[^@\s]+$/;

const SendResult: React.FC<{ result: { ok: boolean; text: string } }> = ({ result }) => {
  const { t } = useLanguage();
  return (
    <p role={result.ok ? 'status' : 'alert'} className={`text-xs ${result.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600'}`}>
      {result.ok ? result.text : `${t('mailTest.notSent')}: ${result.text}`}
    </p>
  );
};

/** Sending the test mail: busy while it goes, then what the webmail answered. */
function useTestSend(mail: ListMail, to: string) {
  const { t } = useLanguage();
  const { getToken } = useAuth();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const send = async () => {
    const token = getToken();
    if (!token || !EMAIL.test(to) || busy) return;
    setBusy(true);
    setResult(null);
    try {
      await mailApi.send(token, { to: [{ email: to }], subject: mail.subject, text: mail.text, html: mail.html });
      setResult({ ok: true, text: t('mailTest.sent', { to }) });
    } catch (err) {
      setResult({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };
  return { busy, result, send };
}

/**
 * Sends one template, filled with the sample codes and the user's signature, through the company
 * webmail: the test mail is the real format, to check both the MAIL_* settings and the look.
 */
export const MailTestTab: React.FC = () => {
  const { t } = useLanguage();
  const templates = useMailTemplates();
  const signature = useMailSignature();
  const [kind, setKind] = useState<MailKind>('ACTIVE_CODE');
  const [typed, setTo] = useState<string | null>(null);
  const to = (typed ?? signature.person.email).trim();
  const sso = isSsoDataMode();
  const filled = listMail(templates.get(kind), SAMPLE_GROUPS, { ...SAMPLE_CONTACT, email: to }, signature.person.name, signature.html);
  const mail = { ...filled, subject: `[Test] ${filled.subject}` };
  const { busy, result, send } = useTestSend(mail, to);

  return (
    <section aria-label={t('mailTest.section')} className="space-y-3 text-xs">
      <p className="text-[11px] text-slate-500 dark:text-slate-400">{t('mailTest.intro')}</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="w-56">
          <span className={labelClass}>{t('mailTest.template')}</span>
          <select aria-label={t('mailTest.template')} value={kind} onChange={(e) => setKind(e.target.value as MailKind)} className={inputClass}>
            {MAIL_KINDS.map((m) => (
              <option key={m.kind} value={m.kind}>
                {t(m.title)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex-1 min-w-[14rem]">
          <span className={labelClass}>{t('mailTest.sendTo')}</span>
          <input type="email" aria-label={t('mailTest.recipient')} className={inputClass} value={typed ?? signature.person.email} onChange={(e) => setTo(e.target.value)} placeholder="name@example.com" />
        </label>
        <button
          type="button"
          onClick={send}
          disabled={!sso || !EMAIL.test(to) || busy}
          title={sso ? undefined : t('mailTest.onlySso')}
          className="px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50 inline-flex items-center gap-1.5"
        >
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
          {t('mailTest.send')}
        </button>
      </div>
      {!sso && <p className="text-[11px] text-amber-700 dark:text-amber-400">{t('mailTest.onlySso')}</p>}
      {result && <SendResult result={result} />}
      <MailPreview mail={mail} />
    </section>
  );
};
