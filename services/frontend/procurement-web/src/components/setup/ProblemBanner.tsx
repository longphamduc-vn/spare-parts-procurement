import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

/** A failed load or save atop a Settings table, with Retry when it can be tried again. */
export const ProblemBanner: React.FC<{ text: string; onRetry?: () => void }> = ({ text, onRetry }) => {
  const { t } = useLanguage();
  return (
    <div role="alert" className="flex items-center gap-2 px-3 py-2 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300">
      <AlertTriangle className="w-4 h-4 shrink-0" />
      <span className="flex-1">{text}</span>
      {onRetry && (
        <button type="button" onClick={onRetry} className="font-semibold hover:underline">
          {t('setup.retry')}
        </button>
      )}
    </div>
  );
};
