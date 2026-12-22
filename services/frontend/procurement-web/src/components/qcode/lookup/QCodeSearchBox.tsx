import React, { useEffect, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, Search, Trash2 } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { FindInput } from '../../common/FindInput';
import { Panel } from '../../common/Panel';
import type { CatalogItem } from '../../../services/itemsApi';
import type { CodeList } from './useQCodeLookup';
import { EmsStockSearchPanel, SEARCH_BTN_CLASS, type UnifiedSearchMode } from './EmsStockSearchPanel';

/** Small text button inside the code-list box (Edit list, Done). */
const GHOST_BTN = 'inline-flex items-center gap-1 px-2 py-1 rounded-lg font-semibold text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40';

/** Folded: one line summary of the pasted Q-Codes. */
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
      <textarea
        rows={4}
        placeholder={t('qcode.pastePlaceholder')}
        value={list.rawInput}
        onChange={(e) => list.setRawInput(e.target.value)}
        onBlur={() => draftCodes.length && list.setRawInput(draftCodes.join('\n'))}
        aria-label={t('qcode.listLabel')}
        className="w-full p-2 font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-surface dark:bg-slate-900 outline-none resize-y focus:ring-2 focus:ring-blue-500/30"
      />
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">{t('qcode.validCodes', { n: draftCodes.length })}</span>
          {list.parsedCodes.length > 0 && (
            <button type="button" onClick={() => list.setIsOpen(false)} className={GHOST_BTN}>
              {t('qcode.done')} <ChevronUp className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <button type="button" disabled={draftCodes.length === 0} onClick={onSearch} className={SEARCH_BTN_CLASS}>
          <Search className="w-3.5 h-3.5" />
          {t('common.search')} ({draftCodes.length})
        </button>
      </div>
    </div>
  );
};

/** Unified search box: pick 1 of 3 EMS query modes (Q-Codes / Catalog / Model) on the left, local filter on the right. */
export const QCodeSearchBox: React.FC<{
  list: CodeList;
  onSearch: () => void;
  onStockResults?: (items: CatalogItem[]) => void;
  unknownCodes: string[];
  unknownLabel: string;
  keyword: string;
  onKeyword: (keyword: string) => void;
  hasItems: boolean;
}> = ({ list, onSearch, onStockResults, unknownCodes, unknownLabel, keyword, onKeyword, hasItems }) => {
  const { t } = useLanguage();
  const [mode, setMode] = useState<UnifiedSearchMode>('codes');
  // Keyword is applied on Enter or when the box loses focus, not while typing: filtering a long list per keystroke lags.
  const [draft, setDraft] = useState(keyword);
  useEffect(() => {
    setDraft(keyword);
  }, [keyword]);

  const modes: { id: UnifiedSearchMode; label: string }[] = [
    { id: 'codes', label: t('qcode.pasteCodes') },
    ...(onStockResults
      ? [
          { id: 'catalog' as const, label: t('qcode.stockSearch.modeCatalog') },
          { id: 'model' as const, label: t('qcode.stockSearch.modeModel') },
        ]
      : []),
  ];

  const isFoldedCodes = mode === 'codes' && !list.isOpen;

  if (isFoldedCodes) {
    return (
      <Panel className="px-4 py-2.5 flex flex-wrap items-center gap-3 text-xs">
        <div className="flex items-center gap-2 shrink-0 flex-wrap" data-tour="qcode-tab-batch">
          <select
            aria-label="Search mode"
            value={mode}
            onChange={(e) => setMode(e.target.value as UnifiedSearchMode)}
            className="h-7 px-2 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-[11px] font-semibold text-slate-700 dark:text-slate-200 outline-none focus:ring-2 focus:ring-blue-500/30"
          >
            {modes.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
          <FoldedList list={list} />
          {unknownCodes.length > 0 && (
            <span className="text-amber-700 dark:text-amber-300 inline-flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              {unknownLabel}: <span className="font-mono">{unknownCodes.join(', ')}</span>
            </span>
          )}
        </div>

        <div className="flex-1 min-w-[200px] lg:border-l lg:border-slate-200 lg:dark:border-slate-700/80 lg:pl-3">
          <label htmlFor="qcode-find" className="sr-only">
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
      </Panel>
    );
  }

  return (
    <Panel className="p-4 flex flex-col lg:flex-row lg:items-start gap-4">
      <div className="text-xs shrink-0 flex gap-3 w-full lg:w-[440px]" data-tour="qcode-tab-batch">
        <div
          className="flex flex-col gap-1 shrink-0 w-24 pr-3 border-r border-slate-200 dark:border-slate-700/80"
          role="tablist"
          aria-orientation="vertical"
        >
          {modes.map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={mode === m.id}
              onClick={() => setMode(m.id)}
              className={`w-full text-left px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap ${
                mode === m.id
                  ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="flex-1 min-w-0 space-y-2.5">
          {mode === 'codes' ? (
            <OpenList list={list} onSearch={onSearch} />
          ) : (
            onStockResults && <EmsStockSearchPanel mode={mode} onResults={onStockResults} />
          )}

          {mode === 'codes' && unknownCodes.length > 0 && (
            <div className="text-amber-700 dark:text-amber-300 flex items-start gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                {unknownLabel}: <span className="font-mono">{unknownCodes.join(', ')}</span>
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="flex-1 min-w-0 space-y-2.5 text-xs lg:border-l lg:border-slate-200 lg:dark:border-slate-700/80 lg:pl-4">
        <label htmlFor="qcode-find" className="flex items-center min-h-7 font-bold text-slate-700 dark:text-slate-300">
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
    </Panel>
  );
};
