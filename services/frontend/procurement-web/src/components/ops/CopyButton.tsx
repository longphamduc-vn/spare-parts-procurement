import React from 'react';
import { Check, Copy, X } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useCopied } from './useCopied';
import { iconButton } from './styles';

/** Copies `text`; a tick for two seconds after, a cross (with the reason) when the browser refused. */
export const CopyButton: React.FC<{ text: string; title: string; label?: string }> = ({ text, title, label }) => {
  const { t } = useLanguage();
  const { copied, failed, copy } = useCopied();
  return (
    <button
      type="button"
      onClick={() => copy(text)}
      className={`${iconButton} inline-flex items-center gap-1 text-[11px]`}
      title={failed ? t('ops.copyFailed', 'The browser did not allow copying') : title}
    >
      {copied ? (
        <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
      ) : failed ? (
        <X className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
      ) : (
        <Copy className="w-3.5 h-3.5" />
      )}
      {label}
    </button>
  );
};
