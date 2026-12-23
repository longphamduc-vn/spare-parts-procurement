import React, { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import type { EmsSyncSettings } from '../../../services/emsPoApi';
import { BTN_PRIMARY, CARD, INPUT, Message } from '../../common/panelUi';
import { syncErrorText } from './syncText';
import type { EmsSync } from './useEmsSync';

type NumberField = 'reload_months' | 'interval_seconds' | 'max_consecutive_errors' | 'query_days';

/** Same limits as procurement-api (ems_po_sync.settings_from). */
const FIELDS: { key: NumberField; label: string; hint: string; min: number; max: number; step: number }[] = [
  { key: 'reload_months', label: 'Months a scheduled run reloads', hint: 'Months back that still hold open lines; 0 to 120.', min: 0, max: 120, step: 1 },
  { key: 'interval_seconds', label: 'Pause between two blocks (s)', hint: 'Spares EMS; 0 to 600.', min: 0, max: 600, step: 0.5 },
  { key: 'max_consecutive_errors', label: 'Stop after errors in a row', hint: '1 to 50.', min: 1, max: 50, step: 1 },
  { key: 'query_days', label: 'Days per EMS query', hint: 'A month is read in ranges of this many days; 1 to 31.', min: 1, max: 31, step: 1 },
];
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];
const WEEKDAY_LABEL = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const parseTimes = (text: string) => text.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);

/** What is wrong in the draft, by field (the server checks the same). */
function checkDraft(draft: EmsSyncSettings, timesText: string) {
  const times = parseTimes(timesText);
  const badTimes = times.some((s) => !TIME.test(s)) || (draft.enabled && times.length === 0);
  const badFields = FIELDS.filter((f) => !(draft[f.key] >= f.min && draft[f.key] <= f.max)).map((f) => f.key);
  const badMonth = !/^\d{4}-(0[1-9]|1[0-2])$/.test(draft.first_month);
  return { times, badTimes, badFields, badMonth, invalid: badTimes || badFields.length > 0 || badMonth };
}

type Edit = (next: EmsSyncSettings) => void;

/** The schedule and the limits of the sync, saved on procurement-api. */
export const SyncSettingsPanel: React.FC<{ sync: EmsSync }> = ({ sync }) => {
  const { t } = useLanguage();
  const config = sync.overview?.config;
  const [draft, setDraft] = useState<EmsSyncSettings | null>(config?.settings ?? null);
  const [timesText, setTimesText] = useState(config?.settings.times.join(', ') ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!config) return;
    setDraft(config.settings);
    setTimesText(config.settings.times.join(', '));
  }, [config]);

  if (!config || !draft) return null;

  const check = checkDraft(draft, timesText);
  const next = { ...draft, times: check.times };
  const dirty = JSON.stringify(next) !== JSON.stringify(config.settings);

  const save = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await sync.saveSettings(next);
      setNotice(t('emsSync.settings.saved', 'Saved. The schedule uses it from the next minute.'));
    } catch (err) {
      setError(syncErrorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={`${CARD} divide-y divide-slate-100 dark:divide-slate-800`}>
      <SettingsHeader version={config.version} updatedBy={config.updated_by} busy={busy} dirty={dirty} invalid={check.invalid} onSave={save} />

      {(error || notice) && (
        <div className="px-5 py-3">
          {error && <Message tone="error">{error}</Message>}
          {notice && <Message tone="success">{notice}</Message>}
        </div>
      )}

      <ScheduleRows draft={draft} edit={setDraft} timesText={timesText} setTimesText={setTimesText} badTimes={check.badTimes} />
      <LimitRows draft={draft} edit={setDraft} badMonth={check.badMonth} badFields={check.badFields} />
    </section>
  );
};

const SettingsHeader: React.FC<{
  version: number | null;
  updatedBy: string;
  busy: boolean;
  dirty: boolean;
  invalid: boolean;
  onSave: () => Promise<void>;
}> = ({ version, updatedBy, busy, dirty, invalid, onSave }) => {
  const { t } = useLanguage();
  return (
    <header className="flex flex-wrap items-center gap-2 px-5 py-3">
      <div className="flex-1">
        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{t('emsSync.settings.title', 'Schedule and limits')}</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {version === null
            ? t('emsSync.settings.defaults', 'Not saved yet: the server defaults are used (schedule off).')
            : t('emsSync.settings.savedBy', 'Saved by {{who}}.', { who: updatedBy })}
        </p>
      </div>
      <button type="button" onClick={() => void onSave()} disabled={busy || !dirty || invalid}
        title={invalid ? t('emsSync.settings.fixFirst', 'Fix the values marked in red first.') : !dirty ? t('emsSync.settings.noChange', 'Nothing changed.') : undefined}
        className={`${BTN_PRIMARY} inline-flex items-center gap-1.5`}>
        <Save className="h-3.5 w-3.5" /> {t('common.save', 'Save')}
      </button>
    </header>
  );
};

const Row: React.FC<{ label: string; htmlFor?: string; hint?: string; bad?: boolean; children: React.ReactNode }> = ({
  label, htmlFor, hint, bad, children,
}) => (
  <div className="grid gap-2 px-5 py-3 sm:grid-cols-[18rem_1fr] sm:items-center">
    <label htmlFor={htmlFor} className="text-xs font-semibold text-slate-700 dark:text-slate-200">{label}</label>
    <div className="flex flex-wrap items-center gap-2">
      {children}
      {hint && <span className={`text-[11px] ${bad ? 'text-rose-700 dark:text-rose-400' : 'text-slate-500 dark:text-slate-400'}`}>{hint}</span>}
    </div>
  </div>
);

const ScheduleRows: React.FC<{
  draft: EmsSyncSettings;
  edit: Edit;
  timesText: string;
  setTimesText: (text: string) => void;
  badTimes: boolean;
}> = ({ draft, edit, timesText, setTimesText, badTimes }) => {
  const { t } = useLanguage();
  const toggleDay = (day: number) =>
    edit({ ...draft, weekdays: draft.weekdays.includes(day) ? draft.weekdays.filter((d) => d !== day) : [...draft.weekdays, day].sort() });
  return (
    <>
      <Row label={t('emsSync.settings.enabled', 'Scheduled runs')} htmlFor="ems-sync-enabled">
        <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
          <input id="ems-sync-enabled" type="checkbox" checked={draft.enabled} onChange={(e) => edit({ ...draft, enabled: e.target.checked })} />
          {t('emsSync.settings.enabledHint', 'Run by itself on the days and times below (EMS needs the SSO sign-in of this PC).')}
        </label>
      </Row>
      <Row label={t('emsSync.settings.weekdays', 'Days')}>
        <div className="flex flex-wrap gap-1" role="group" aria-label={t('emsSync.settings.weekdays', 'Days')}>
          {WEEKDAYS.map((day) => (
            <button key={day} type="button" aria-pressed={draft.weekdays.includes(day)} onClick={() => toggleDay(day)}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${draft.weekdays.includes(day)
                ? 'bg-blue-600 text-white hover:bg-blue-700'
                : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'}`}>
              {t(`emsSync.weekday.${day}`, WEEKDAY_LABEL[day - 1])}
            </button>
          ))}
        </div>
      </Row>
      <Row label={t('emsSync.settings.times', 'Times')} htmlFor="ems-sync-times" bad={badTimes}
        hint={t('emsSync.settings.timesHint', 'HH:MM, separated by commas, e.g. 07:30, 13:30.')}>
        <input id="ems-sync-times" value={timesText} onChange={(e) => setTimesText(e.target.value)}
          aria-invalid={badTimes} className={`${INPUT} w-48 font-mono`} />
      </Row>
    </>
  );
};

const LimitRows: React.FC<{ draft: EmsSyncSettings; edit: Edit; badMonth: boolean; badFields: NumberField[] }> = ({
  draft, edit, badMonth, badFields,
}) => {
  const { t } = useLanguage();
  return (
    <>
      <Row label={t('emsSync.settings.firstMonth', 'First month of the first load')} htmlFor="ems-sync-first" bad={badMonth}
        hint={t('emsSync.settings.firstMonthHint', 'YYYY-MM; "Load missing months" goes back to it.')}>
        <input id="ems-sync-first" value={draft.first_month} onChange={(e) => edit({ ...draft, first_month: e.target.value })}
          aria-invalid={badMonth} className={`${INPUT} w-28 font-mono`} />
      </Row>
      {FIELDS.map((f) => (
        <Row key={f.key} label={t(`emsSync.settings.${f.key}`, f.label)} htmlFor={`ems-sync-${f.key}`} bad={badFields.includes(f.key)}
          hint={t(`emsSync.settings.${f.key}Hint`, f.hint)}>
          <input id={`ems-sync-${f.key}`} type="number" min={f.min} max={f.max} step={f.step} value={draft[f.key]}
            onChange={(e) => edit({ ...draft, [f.key]: Number(e.target.value) })}
            aria-invalid={badFields.includes(f.key)} className={`${INPUT} w-28 text-right font-mono tabular-nums`} />
        </Row>
      ))}
    </>
  );
};
