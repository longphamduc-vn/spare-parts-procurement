import React, { useState } from 'react';
import { Loader2, Send } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { isSsoDataMode } from '../../../data/dataMode';
import { usePersistentState } from '../../../hooks/usePersistentState';
import { mailApi } from '../../../services/mailApi';
import { inputClass, labelClass } from '../../common/Drawer';
import { useLanguage } from '../../../context/LanguageContext';

/** Sends a short test mail through the company webmail, to check the MAIL_* settings and the SSO login. */
export const MailTestBlock: React.FC = () => {
  const { t } = useLanguage();
  const { getToken, session } = useAuth();
  const [to, setTo] = usePersistentState('ops_procurement_mail_test_to', '', { raw: true });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const sso = isSsoDataMode();
  const valid = /^[^@\s]+@[^@\s]+$/.test(to.trim());

  const send = async () => {
    const token = getToken();
    if (!token || !valid || busy) return;
    setBusy(true);
    setResult(null);
    const who = session?.user ? `${session.user.employee_name} (${session.user.employee_number})` : 'procurement-web';
    try {
      await mailApi.send(token, {
        to: [{ email: to.trim() }],
        subject: '[Procurement] Test mail',
        text: `This is a test mail from the procurement system.\n\nSent by: ${who}\nTime: ${new Date().toLocaleString()}`,
      });
      setResult({ ok: true, text: t('mailTest.sent', { to: to.trim() }) });
    } catch (err) {
      setResult({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Test mail" className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-2">
      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{t('mailTest.title')}</h3>
      <p className="text-[11px] text-slate-500 dark:text-slate-400">
        {t('mailTest.intro')}
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex-1 min-w-[16rem]">
          <span className={labelClass}>{t('mailTest.sendTo')}</span>
          <input
            type="email"
            aria-label="Test mail recipient"
            className={inputClass}
            value={to}
            onChange={(e) => setTo(e.target.value)}
            placeholder="name@company.com"
          />
        </label>
        <button
          type="button"
          onClick={send}
          disabled={!sso || !valid || busy}
          className="h-9 px-3 rounded-lg text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 inline-flex items-center gap-1.5"
        >
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
          {t('mailTest.send')}
        </button>
      </div>
      {!sso && <p className="text-[11px] text-amber-700 dark:text-amber-400">{t('mailTest.onlySso')}</p>}
      {result && (
        <p role={result.ok ? 'status' : 'alert'} className={`text-xs ${result.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600'}`}>
          {result.ok ? result.text : `${t('mailTest.notSent')}: ${result.text}`}
        </p>
      )}
    </section>
  );
};
