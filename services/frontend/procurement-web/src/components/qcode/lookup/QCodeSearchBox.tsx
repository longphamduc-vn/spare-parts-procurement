import React, { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { FindInput } from '../../common/FindInput';
import { Panel } from '../../common/Panel';
import { Tabs } from '../../common/Tabs';
import { parseCodeList } from '../../../utils/qcodeFilters';
import type { CatalogItem } from '../../../services/itemsApi';
import type { CodeList } from './useQCodeLookup';
import { EmsStockSearchPanel, type UnifiedSearchMode } from './EmsStockSearchPanel';
import { ListSearchInput } from './ListSearchInput';

/** Splits pasted/typed codes (comma, semicolon, tab, space, newline) onto separate lines immediately. */
function formatMultilineCodes(raw: string): string {
  const endsWithSep = /[\s,;]+$/.test(raw);
  const codes = parseCodeList(raw);
  if (codes.length === 0) return '';
  return endsWithSep ? `${codes.join('\n')}\n` : codes.join('\n');
}

/**
 * Compact single-row unified search bar: horizontal mode tabs (Q-Codes / Catalog / Model) on the
 * left, the query in the middle (Q-Codes and Model use `ListSearchInput`), and local filter on the right.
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

  return (
    <Panel className="px-3 py-2 text-xs space-y-2">
      <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
        <div className="shrink-0 self-start lg:self-auto">
          <Tabs variant="segmented" tabs={modes} active={mode} onChange={setMode} ariaLabel={t('qcode.searchMode')} />
        </div>

        <div className="flex-1 min-w-0 lg:min-w-[360px]" data-tour="qcode-tab-batch">
          {mode === 'codes' ? (
            <ListSearchInput
              tour="qcode-batch-box"
              value={list.rawInput}
              onChange={list.setRawInput}
              onClear={list.clear}
              entries={list.draftCodes}
              formatLines={formatMultilineCodes}
              inlineSeparator=" "
              onSearch={onSearch}
              placeholder={t('qcode.pastePlaceholder')}
              label={t('qcode.listLabel')}
              countText={t('qcode.validCodes', { n: list.draftCodes.length })}
            />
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
