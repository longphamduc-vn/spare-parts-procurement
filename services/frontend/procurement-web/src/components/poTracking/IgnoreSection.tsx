import React, { useState } from 'react';
import { EyeOff, Undo2 } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { buttonClass, inputClass, labelClass } from '../common/Drawer';
import { emsPoApi, type EmsPoLine } from '../../services/emsPoApi';
import { poErrorText } from './poErrors';

/** Setting a line aside (a rejected PRV created by mistake) with a reason, or taking it back. */
export const IgnoreSection: React.FC<{ line: EmsPoLine; canIgnore: boolean; onChanged: (line: EmsPoLine) => void }> = ({
  line, canIgnore, onChanged,
}) => {
  const { t } = useLanguage();
  const { getToken } = useAuth();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!canIgnore && !line.ignored) return null;

  const send = async (ignored: boolean) => {
    const token = getToken();
    if (!token) return setError(t('poTracking.errors.signedOut', 'Sign in to procurement-api first.'));
    setBusy(true);
    setError(null);
    try {
      onChanged(await emsPoApi.ignore(token, line.wo_no, ignored, note));
      setNote('');
    } catch (err) {
      setError(poErrorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-2 border-t border-slate-100 pt-4 dark:border-slate-800">
      <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">{t('poTracking.ignoreTitle', 'Set aside')}</h3>
      {error && <p role="alert" className="text-rose-700 dark:text-rose-300">{error}</p>}
      {line.ignored ? (
        <IgnoredRow line={line} canTakeBack={canIgnore} busy={busy} onTakeBack={() => void send(false)} />
      ) : (
        <IgnoreForm note={note} onNote={setNote} busy={busy} onIgnore={() => void send(true)} />
      )}
    </section>
  );
};

const IgnoredRow: React.FC<{ line: EmsPoLine; canTakeBack: boolean; busy: boolean; onTakeBack: () => void }> = ({
  line, canTakeBack, busy, onTakeBack,
}) => {
  const { t } = useLanguage();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p className="flex-1 text-slate-700 dark:text-slate-300">
        {t('poTracking.ignoredBy', 'Set aside by {{who}}: {{note}}', { who: line.ignored_by, note: line.ignore_note })}
      </p>
      {canTakeBack && (
        <button type="button" disabled={busy} onClick={onTakeBack} className={buttonClass.secondary}>
          <Undo2 className="h-3.5 w-3.5" /> {t('poTracking.takeBack', 'Take back')}
        </button>
      )}
    </div>
  );
};

const IgnoreForm: React.FC<{ note: string; onNote: (note: string) => void; busy: boolean; onIgnore: () => void }> = ({
  note, onNote, busy, onIgnore,
}) => {
  const { t } = useLanguage();
  const missing = !note.trim();
  return (
    <>
      <p className="text-[11px] text-slate-500 dark:text-slate-400">
        {t('poTracking.ignoreHint', 'For a PRV created by mistake: the line leaves "Needs action" and the open lists.')}
      </p>
      <label htmlFor="po-ignore-note" className={labelClass}>{t('poTracking.ignoreNote', 'Reason')}</label>
      <div className="flex gap-2">
        <input id="po-ignore-note" value={note} onChange={(e) => onNote(e.target.value)} maxLength={500} className={inputClass}
          placeholder={t('poTracking.ignorePlaceholder', 'e.g. PRV created twice')} />
        <button type="button" disabled={busy || missing} onClick={onIgnore} className={buttonClass.secondary}
          title={missing ? t('poTracking.ignoreNeedsNote', 'Write the reason first.') : undefined}>
          <EyeOff className="h-3.5 w-3.5" /> {t('poTracking.ignore', 'Set aside')}
        </button>
      </div>
    </>
  );
};
