import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ChevronDown, List, Search, Trash2 } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { FindInput } from '../../common/FindInput';
import { Panel } from '../../common/Panel';
import { parseCodeList } from '../../../utils/qcodeFilters';
import type { CatalogItem } from '../../../services/itemsApi';
import type { CodeList } from './useQCodeLookup';
import { EmsStockSearchPanel, SEARCH_BTN_CLASS, type UnifiedSearchMode } from './EmsStockSearchPanel';

/** Small text button inside the code-list popover. */
const GHOST_BTN = 'inline-flex items-center gap-1 px-2 py-1 rounded-lg font-semibold text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40';

/** Splits pasted/typed codes (comma, semicolon, tab, space, newline) onto separate lines immediately. */
function formatMultilineCodes(raw: string): string {
  const endsWithSep = /[\s,;]+$/.test(raw);
  const codes = parseCodeList(raw);
  if (codes.length === 0) return '';
  return endsWithSep ? `${codes.join('\n')}\n` : codes.join('\n');
}

/**
 * Compact single-row unified search bar: horizontal mode tabs (Q-Codes / Catalog / Model) on the
 * left, fixed-height query input in the middle (Q-Codes opens a floating popover textarea for
 * multi-line editing so the bar never stretches the layout), and local filter on the right.
 */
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
  const [popoverOpen, setPopoverOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // Keyword is applied on Enter or when the box loses focus, not while typing: filtering a long list per keystroke lags.
  const [draft, setDraft] = useState(keyword);
  useEffect(() => {
    setDraft(keyword);
  }, [keyword]);

  useEffect(() => {
    if (!popoverOpen) return;
    requestAnimationFrame(() => {
      const target = textareaRef.current;
      if (!target) return;
      target.focus();
      const len = target.value.length;
      target.setSelectionRange(len, len);
      target.scrollTop = target.scrollHeight;
    });
    const onOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setPopoverOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPopoverOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [popoverOpen]);

  const modes: { id: UnifiedSearchMode; label: string }[] = [
    { id: 'codes', label: t('qcode.pasteCodes') },
    ...(onStockResults
      ? [
          { id: 'catalog' as const, label: t('qcode.stockSearch.modeCatalog') },
          { id: 'model' as const, label: t('qcode.stockSearch.modeModel') },
        ]
      : []),
  ];

  const handleModeChange = (next: UnifiedSearchMode) => {
    setMode(next);
    setPopoverOpen(false);
  };

  const triggerSearch = () => {
    setPopoverOpen(false);
    onSearch();
  };

  // Single-line display of pasted codes so newlines never expand the bar.
  const singleLineValue = list.rawInput.replace(/[\r\n\t]+/g, ' ');
  const { draftCodes } = list;

  return (
    <Panel className="px-3 py-2 text-xs space-y-2">
      <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
        <div
          className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80 shrink-0 self-start lg:self-auto"
          role="tablist"
          aria-orientation="horizontal"
        >
          {modes.map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={mode === m.id}
              onClick={() => handleModeChange(m.id)}
              className={`px-2.5 h-7 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap ${
                mode === m.id
                  ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="flex-1 min-w-0 lg:min-w-[360px]" data-tour="qcode-tab-batch">
          {mode === 'codes' ? (
            <div className="relative flex items-center gap-2" ref={popoverRef} data-tour="qcode-batch-box">
              <div className="relative flex-1 min-w-0">
                <input
                  type="text"
                  value={singleLineValue}
                  onChange={(e) => list.setRawInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && draftCodes.length > 0) {
                      e.preventDefault();
                      triggerSearch();
                    }
                  }}
                  onPaste={(e) => {
                    const text = e.clipboardData.getData('text');
                    if (text && /[\r\n\t]/.test(text)) {
                      e.preventDefault();
                      const input = e.currentTarget;
                      const start = input.selectionStart ?? singleLineValue.length;
                      const end = input.selectionEnd ?? singleLineValue.length;
                      const next = `${singleLineValue.slice(0, start)}${text}${singleLineValue.slice(end)}`;
                      list.setRawInput(next);
                    }
                  }}
                  placeholder={t('qcode.pastePlaceholder')}
                  aria-label={t('qcode.listLabel')}
                  className="w-full h-8 pl-2.5 pr-16 font-mono text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-surface dark:bg-slate-900 outline-none focus:ring-2 focus:ring-blue-500/30"
                />
                <div className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
                  {list.rawInput && (
                    <button
                      type="button"
                      onClick={list.clear}
                      title={t('qcode.clearList')}
                      aria-label={t('qcode.clearList')}
                      className="p-1 rounded text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setPopoverOpen((o) => {
                        const next = !o;
                        if (next && list.rawInput) {
                          list.setRawInput(formatMultilineCodes(list.rawInput));
                        }
                        return next;
                      });
                    }}
                    aria-expanded={popoverOpen}
                    title={t('qcode.editList')}
                    aria-label={t('qcode.editList')}
                    className={`inline-flex items-center gap-0.5 px-1.5 h-6 rounded text-[11px] font-semibold transition-colors ${
                      popoverOpen
                        ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-300'
                        : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <List className="w-3.5 h-3.5" />
                    <ChevronDown className={`w-3 h-3 transition-transform ${popoverOpen ? 'rotate-180' : ''}`} />
                  </button>
                </div>
              </div>

              <button type="button" disabled={draftCodes.length === 0} onClick={triggerSearch} className={`${SEARCH_BTN_CLASS} shrink-0`}>
                <Search className="w-3.5 h-3.5" />
                {t('common.search')} ({draftCodes.length})
              </button>

              {popoverOpen && (
                <div className="absolute z-30 left-0 right-0 sm:right-auto sm:w-[440px] top-full mt-1.5 p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl space-y-2">
                  <textarea
                    ref={textareaRef}
                    autoFocus
                    rows={7}
                    placeholder={t('qcode.pastePlaceholder')}
                    value={list.rawInput}
                    onChange={(e) => list.setRawInput(formatMultilineCodes(e.target.value))}
                    onPaste={(e) => {
                      const text = e.clipboardData.getData('text');
                      if (!text) return;
                      e.preventDefault();
                      const el = e.currentTarget;
                      const start = el.selectionStart ?? list.rawInput.length;
                      const end = el.selectionEnd ?? list.rawInput.length;
                      const merged = `${list.rawInput.slice(0, start)}\n${text}\n${list.rawInput.slice(end)}`;
                      const next = formatMultilineCodes(merged);
                      list.setRawInput(next);
                      requestAnimationFrame(() => {
                        const target = textareaRef.current;
                        if (!target) return;
                        target.focus();
                        target.setSelectionRange(next.length, next.length);
                        target.scrollTop = target.scrollHeight;
                      });
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Tab' && !e.shiftKey) {
                        e.preventDefault();
                        const next = formatMultilineCodes(`${list.rawInput}\n`);
                        list.setRawInput(next);
                        requestAnimationFrame(() => {
                          const target = textareaRef.current;
                          if (!target) return;
                          target.setSelectionRange(next.length, next.length);
                          target.scrollTop = target.scrollHeight;
                        });
                      }
                    }}
                    onBlur={() => draftCodes.length && list.setRawInput(draftCodes.join('\n'))}
                    aria-label={t('qcode.listLabel')}
                    className="w-full p-2 font-mono text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-surface dark:bg-slate-950 outline-none resize-none overflow-y-auto focus:ring-2 focus:ring-blue-500/30"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {t('qcode.validCodes', { n: draftCodes.length })}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {list.rawInput && (
                        <button type="button" onClick={list.clear} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30">
                          <Trash2 className="w-3 h-3" />
                          {t('qcode.clearList')}
                        </button>
                      )}
                      <button type="button" onClick={() => setPopoverOpen(false)} className={GHOST_BTN}>
                        {t('qcode.done')}
                      </button>
                      <button type="button" disabled={draftCodes.length === 0} onClick={triggerSearch} className={SEARCH_BTN_CLASS}>
                        <Search className="w-3.5 h-3.5" />
                        {t('common.search')} ({draftCodes.length})
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            onStockResults && <EmsStockSearchPanel mode={mode} onResults={onStockResults} />
          )}
        </div>

        <div className="lg:w-[280px] xl:w-[320px] shrink-0 lg:border-l lg:border-slate-200 lg:dark:border-slate-700/80 lg:pl-3">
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
      </div>

      {mode === 'codes' && unknownCodes.length > 0 && (
        <div className="text-amber-700 dark:text-amber-300 flex items-center gap-1.5 text-[11px]">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">
            {unknownLabel}: <span className="font-mono">{unknownCodes.join(', ')}</span>
          </span>
        </div>
      )}
    </Panel>
  );
};
