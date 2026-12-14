import React, { useEffect, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, Search, Trash2 } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { FindInput } from '../../common/FindInput';
import type { CodeList } from './useQCodeLookup';

/** Small text button inside the code-list box (Edit list, Done). */
const GHOST_BTN = 'inline-flex items-center gap-1 px-2 py-1 rounded-lg font-semibold text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40';

/** Folded: one line, the codes then the find box beside it. */
const FoldedList: React.FC<{ list: CodeList }> = ({ list }) => {
  const { t } = useLanguage();
  const { parsedCodes } = list;
  return (
    <div className="flex items-center gap-1.5 flex-wrap">
      <span className="font-bold text-slate-700 dark:text-slate-300">{t('qcode.codesCount', { n: parsedCodes.length })}</span>
      {parsedCodes.slice(0, 6).map((c) => (
        <span key={c} className="font-mono text-[11px] px-1.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800">
          {c}
        </span>
      ))}
      {parsedCodes.length > 6 && <span className="text-slate-500 dark:text-slate-400">+{parsedCodes.length - 6}</span>}
      <button type="button" onClick={() => list.setIsOpen(true)} className={GHOST_BTN}>
        {t('qcode.editList')} <ChevronDown className="w-3.5 h-3.5" />
      </button>
      {list.rawInput && (
        <button type="button" onClick={list.clear} title={t('qcode.clearList')} aria-label={t('qcode.clearList')} className="p-1 text-slate-500 hover:text-rose-600 dark:text-slate-400">
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
};

const OpenList: React.FC<{ list: CodeList; onSearch: () => void }> = ({ list, onSearch }) => {
  const { t } = useLanguage();
  const { draftCodes } = list;
  return (
    <div className="space-y-2" data-tour="qcode-batch-box">
      <div className="flex items-center justify-between flex-wrap gap-2 min-h-6">
        <span className="font-bold text-slate-700 dark:text-slate-300">{t('qcode.pasteCodes')}</span>
        {list.parsedCodes.length > 0 && (
          <button type="button" onClick={() => list.setIsOpen(false)} className={GHOST_BTN}>
            {t('qcode.done')} <ChevronUp className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      <textarea
        rows={6}
        placeholder={t('qcode.pastePlaceholder')}
        value={list.rawInput}
        onChange={(e) => list.setRawInput(e.target.value)}
        onBlur={() => draftCodes.length && list.setRawInput(draftCodes.join('\n'))}
        aria-label={t('qcode.listLabel')}
        className="w-full p-2 font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-surface dark:bg-slate-900 outline-none resize-y"
      />
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-slate-500 dark:text-slate-400">{t('qcode.validCodes', { n: draftCodes.length })}</span>
        <button
          type="button"
          disabled={draftCodes.length === 0}
          onClick={onSearch}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50"
        >
          <Search className="w-3.5 h-3.5" />
          {t('common.search')} ({draftCodes.length})
        </button>
      </div>
    </div>
  );
};

/** Code list on the left, the keyword find on the right. */
export const QCodeSearchBox: React.FC<{
  list: CodeList;
  onSearch: () => void;
  unknownCodes: string[];
  unknownLabel: string;
  keyword: string;
  onKeyword: (keyword: string) => void;
  hasItems: boolean;
}> = ({ list, onSearch, unknownCodes, unknownLabel, keyword, onKeyword, hasItems }) => {
  const { t } = useLanguage();
  // Keyword is applied on Enter or when the box loses focus, not while typing: filtering a long list per keystroke lags.
  const [draft, setDraft] = useState(keyword);
  useEffect(() => {
    setDraft(keyword);
  }, [keyword]);

  return (
    <section
      className={`bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-sm flex flex-wrap gap-4 ${list.isOpen ? 'items-start' : 'items-center'}`}
    >
      <div className={`text-xs shrink-0 ${list.isOpen ? 'w-full sm:w-64' : ''}`} data-tour="qcode-tab-batch">
        {list.isOpen ? <OpenList list={list} onSearch={onSearch} /> : <FoldedList list={list} />}
        {unknownCodes.length > 0 && (
          <div className="mt-2 text-amber-700 dark:text-amber-300 flex items-start gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>
              {unknownLabel}: <span className="font-mono">{unknownCodes.join(', ')}</span>
            </span>
          </div>
        )}
      </div>

      <div className="flex-1 min-w-0 space-y-2 text-xs">
        {/* Same title row height as the code list, so both boxes start on one line. */}
        <label htmlFor="qcode-find" className={list.isOpen ? 'flex items-center min-h-6 font-bold text-slate-700 dark:text-slate-300' : 'sr-only'}>
          {t('qcode.findInResults')}
        </label>
        <FindInput
          id="qcode-find"
          tour="qcode-keyword-box"
          value={draft}
          onChange={setDraft}
          onClear={() => {
            setDraft('');
            onKeyword('');
          }}
          clearLabel={t('qcode.clearSearch')}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onKeyword(draft);
          }}
          onBlur={() => draft !== keyword && onKeyword(draft)}
          placeholder={t('qcode.searchPlaceholder')}
          disabled={!hasItems}
          title={hasItems ? undefined : t('qcode.findNeedsCodes')}
        />
      </div>
    </section>
  );
};
