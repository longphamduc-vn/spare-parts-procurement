import React, { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { lookupQCode } from '../../data/nexacroItems';
import { useItemCheck } from '../../hooks/useItemCheck';
import { parseCodeList } from '../../utils/qcodeFilters';
import { buttonClass, inputClass } from '../common/Drawer';

/**
 * Asks which Q-Codes a new rule is for (one or a pasted list), then hands the known ones to the
 * rule drawer. Codes outside the catalog are named and left out.
 */
export const NewRuleDialog: React.FC<{ onNext: (codes: string[]) => void; onClose: () => void }> = ({ onNext, onClose }) => {
  const { t } = useLanguage();
  const [text, setText] = useState('');
  const codes = parseCodeList(text);
  const known = codes.filter((c) => lookupQCode(c));
  const unknown = codes.filter((c) => !lookupQCode(c));
  // Codes the app has not seen yet are read from procurement-api before being called unknown.
  const check = useItemCheck(unknown);
  const next = () => known.length > 0 && !check.checking && onNext(known);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fadeIn"
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('rules.newRule')}
        className="bg-surface dark:bg-slate-900 rounded-2xl max-w-md w-full p-5 border border-slate-200 dark:border-slate-800 shadow-2xl space-y-3 text-xs"
      >
        <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">{t('rules.newRule')}</h3>
        <label className="block space-y-1">
          <span className="font-semibold text-slate-700 dark:text-slate-300">{t('rules.newCodes')}</span>
          {/* A textarea: a one-line input drops the line breaks of a pasted column of codes. */}
          <textarea
            autoFocus
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && next()}
            placeholder="QCAD20056, QCAD50267"
            className={`${inputClass} font-mono`}
          />
        </label>
        <p className="text-slate-500 dark:text-slate-400">{t('rules.newCodesHint')}</p>
        {check.checking && unknown.length > 0 && (
          <p className="text-slate-500 dark:text-slate-400">{t('importer.checkingCodes', { n: unknown.length })}</p>
        )}
        {check.error && <p className="text-rose-600 dark:text-rose-400">{t('importer.checkFailed', { error: check.error })}</p>}
        {!check.checking && unknown.length > 0 && (
          <p className="flex items-start gap-1.5 text-amber-700 dark:text-amber-400">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>
              {t('rules.notInCatalogCode', { code: unknown.join(', ') })}
            </span>
          </p>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            {t('common.cancel')}
          </button>
          <button type="button" onClick={next} disabled={known.length === 0 || check.checking} className={buttonClass.primary}>
            {t('rules.newRuleNext', { n: known.length })}
          </button>
        </div>
      </div>
    </div>
  );
};
