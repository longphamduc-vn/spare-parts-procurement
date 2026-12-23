import React, { useEffect, useState } from 'react';
import { BellRing, Save } from 'lucide-react';
import { usePersistentState } from '../../../hooks/usePersistentState';
import { DEFAULT_OVERDUE_POLICY, OverduePolicy } from '../../../utils/overdue';
import { OVERDUE_POLICY_KEY } from '../../../hooks/useOverdue';
import { useLanguage } from '../../../context/LanguageContext';
import { SavedBy } from '../SavedBy';

/** Limits are whole numbers from 0 (off) to MAX (hours or days). */
const MAX = 90;

const FIELDS: { key: keyof OverduePolicy; label: string; unit: 'hours' | 'days'; who: string }[] = [
  { key: 'lecReviewHours', label: 'Waiting for the LEC check', unit: 'hours', who: 'LEC' },
  { key: 'feedbackHours', label: "Waiting for the requestor's answer", unit: 'hours', who: 'Requestor' },
  { key: 'poDays', label: 'Approved, no PO yet', unit: 'days', who: 'LEC' },
  { key: 'etaGraceDays', label: 'Past the ETA', unit: 'days', who: 'LEC and requestor' },
];

/**
 * Settings > Overdue alerts (ADMIN): how long a step may wait before whoever must act is warned,
 * in the app (bell of the header) and by a Windows notification. 0 turns an alert off.
 */
export const OverdueAlertsTab: React.FC<{ canEdit: boolean }> = ({ canEdit }) => {
  const { t } = useLanguage();
  const [saved, setSaved] = usePersistentState<OverduePolicy>(OVERDUE_POLICY_KEY, DEFAULT_OVERDUE_POLICY);
  const [draft, setDraft] = useState<OverduePolicy>({ ...DEFAULT_OVERDUE_POLICY, ...saved });
  useEffect(() => setDraft({ ...DEFAULT_OVERDUE_POLICY, ...saved }), [saved]);
  const dirty = FIELDS.some((f) => draft[f.key] !== { ...DEFAULT_OVERDUE_POLICY, ...saved }[f.key]);

  return (
    <section className="bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
      <div>
        <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
          <BellRing className="w-5 h-5 text-rose-600" /> {t('alerts.title', 'Overdue alerts')} <SavedBy storageKey={OVERDUE_POLICY_KEY} />
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 max-w-2xl">
          {t('alerts.intro', 'A requisition that waits longer than these limits warns whoever must act: in the app (bell of the header) and by a Windows notification. 0 turns an alert off; at most {{max}}.', { max: MAX })}
          {!canEdit && ` ${t('alerts.adminOnly', 'Only an admin changes them.')}`}
        </p>
      </div>
      <table className="text-xs">
        <tbody>
          {FIELDS.map((f) => (
            <tr key={f.key}>
              <td className="pr-4 py-1.5 font-semibold text-slate-700 dark:text-slate-200">{t(`alerts.${f.key}`, f.label)}</td>
              <td className="pr-2 py-1.5">
                <input
                  type="number"
                  min={0}
                  max={MAX}
                  step={1}
                  aria-label={t(`alerts.${f.key}`, f.label)}
                  value={draft[f.key]}
                  disabled={!canEdit}
                  onChange={(e) => setDraft({ ...draft, [f.key]: Math.min(MAX, Math.max(0, Math.round(Number(e.target.value) || 0))) })}
                  className="w-20 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </td>
              <td className="pr-4 text-slate-500 dark:text-slate-400">{t(`alerts.${f.unit}`, f.unit)}</td>
              <td className="text-slate-500 dark:text-slate-400">{t(`alerts.who_${f.key}`, f.who)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {canEdit && (
        <button
          type="button"
          disabled={!dirty}
          onClick={() => setSaved(draft)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold"
        >
          <Save className="w-3.5 h-3.5" /> {t('common.save', 'Save')}
        </button>
      )}
    </section>
  );
};
