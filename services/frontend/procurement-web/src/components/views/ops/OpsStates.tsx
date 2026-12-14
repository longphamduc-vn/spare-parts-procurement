import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';

/** A load of the Operations area failed: the reason, never an empty table that reads as "no data". */
export const OpsLoadError: React.FC<{ error: string }> = ({ error }) => {
  const { t } = useLanguage();
  if (!error) return null;
  return (
    <div role="alert" className="flex items-start gap-2 px-3 py-2 rounded-xl text-xs bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900">
      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
      <span><strong>{t('ops.loadFailed', 'Could not load')}:</strong> {error}</span>
    </div>
  );
};

export const OpsLoading: React.FC = () => {
  const { t } = useLanguage();
  return <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">{t('ops.loading', 'Loading…')}</div>;
};
