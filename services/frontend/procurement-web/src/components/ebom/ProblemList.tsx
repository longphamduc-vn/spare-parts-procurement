import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import type { Translate } from '../../i18n/translate';
import { loadErrorText } from '../../hooks/useLoad';
import { ApiError } from '../../services/procurementApi';
import type { EbomProblem } from '../../types/ebom';

/** Problems listed before "and N more". */
const SHOWN = 30;

/** A problem or warning of a save in the user's language; the server's text for a code the web does not know. */
export function problemText(t: Translate, p: EbomProblem): string {
  return t(`ebom.problem.${p.code}`, p.message, { key: p.key.replace(/\|/g, ' · ') });
}

/** A failed call in the user's language, by its code; else the server's text. */
export function errorText(t: Translate, err: unknown): string {
  if (err instanceof ApiError) return t(`ebom.error.${err.code}`, err.detail);
  return loadErrorText(err);
}

const TONE = {
  danger: 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300',
  warning: 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300',
} as const;

/** The problems of a refused save (danger) or the warnings of a save (warning). */
export const ProblemList: React.FC<{ items: readonly EbomProblem[]; tone: keyof typeof TONE; title?: string }> = ({ items, tone, title }) => {
  const { t } = useLanguage();
  if (!items.length) return null;
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={`p-3 rounded-lg space-y-1 ${TONE[tone]}`}>
      {title && <div className="font-bold flex items-center gap-1.5"><AlertTriangle className="w-3.5 h-3.5" /> {title}</div>}
      <ul className="space-y-0.5 list-disc pl-4">
        {items.slice(0, SHOWN).map((p, i) => (
          <li key={`${p.code}|${p.key}|${i}`}>{problemText(t, p)}</li>
        ))}
      </ul>
      {items.length > SHOWN && <div>{t('ebom.save.more', { n: items.length - SHOWN })}</div>}
    </div>
  );
};
