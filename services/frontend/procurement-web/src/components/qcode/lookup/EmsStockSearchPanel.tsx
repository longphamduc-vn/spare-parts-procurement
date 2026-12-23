import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, RefreshCw, Search } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useLanguage } from '../../../context/LanguageContext';
import { itemsApi, type CatalogItem, type ItemCategory, type StockSearchResult } from '../../../services/itemsApi';
import { itemErrorText } from '../../../utils/itemSync';
import { MAX_SEARCH_MODELS, MIN_MODEL_LENGTH, modelLines, parseModelList } from '../../../utils/modelList';
import { useToast } from '../../common/Toast';
import { ListSearchInput } from './ListSearchInput';
import { SEARCH_BTN_CLASS } from './searchStyles';

export type UnifiedSearchMode = 'codes' | 'catalog' | 'model';

const INPUT_CLASS =
  'w-full px-2.5 py-1.5 h-8 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-surface dark:bg-slate-900 outline-none focus:ring-2 focus:ring-blue-500/30';

/** Why a model list cannot be searched (an i18n key), or null. */
function modelListProblem(models: string[]): string | null {
  if (models.some((m) => m.length < MIN_MODEL_LENGTH)) return 'qcode.stockSearch.needModel';
  if (models.length > MAX_SEARCH_MODELS) return 'qcode.stockSearch.tooManyModels';
  return null;
}

interface Props {
  mode: 'catalog' | 'model';
  onResults: (items: CatalogItem[]) => void;
}

/** Catalog or Model EMS stock query body (one of the 3 search modes inside QCodeSearchBox). */
export const EmsStockSearchPanel: React.FC<Props> = ({ mode, onResults }) => {
  const { getToken } = useAuth();
  const { t } = useLanguage();
  const notify = useToast();

  const [categories, setCategories] = useState<ItemCategory[]>([]);
  const [categoriesLoading, setCategoriesLoading] = useState(false);
  const [catalogQuery, setCatalogQuery] = useState('');
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [categoryCode, setCategoryCode] = useState('');
  const [categoryDesc, setCategoryDesc] = useState('');
  const [model, setModel] = useState('');
  const [stockOnly, setStockOnly] = useState(mode === 'catalog');
  const [loading, setLoading] = useState(false);
  const comboRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setStockOnly(mode === 'catalog');
    setCatalogOpen(false);
  }, [mode]);

  useEffect(() => {
    if (mode !== 'catalog') return;
    const token = getToken();
    if (!token) return;
    let alive = true;
    itemsApi
      .listCategories(token)
      .then((res) => {
        if (alive) setCategories(res.categories);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [mode, getToken]);

  useEffect(() => {
    if (!catalogOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (comboRef.current && !comboRef.current.contains(e.target as Node)) {
        setCatalogOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [catalogOpen]);

  const filteredCategories = useMemo(() => {
    const q = catalogQuery.trim().toLowerCase();
    if (!q) return categories.slice(0, 80);
    return categories
      .filter((c) => c.code.toLowerCase().includes(q) || c.description.toLowerCase().includes(q))
      .slice(0, 80);
  }, [categories, catalogQuery]);

  const handleLoadCategories = async () => {
    const token = getToken();
    if (!token) {
      notify(t('qcode.stockSearch.failed', { reason: t('qcode.notSignedIn') }), { tone: 'warning' });
      return;
    }
    setCategoriesLoading(true);
    try {
      const res = await itemsApi.refreshCategories(token);
      setCategories(res.categories);
      setCatalogOpen(res.categories.length > 0);
      notify(t('qcode.stockSearch.categoriesLoaded', { n: res.categories.length }));
    } catch (err) {
      notify(itemErrorText(t, err), { tone: 'warning' });
    } finally {
      setCategoriesLoading(false);
    }
  };

  const handleSelectCategory = (cat: ItemCategory) => {
    setCategoryCode(cat.code);
    setCategoryDesc(cat.description);
    setCatalogQuery(`${cat.code} — ${cat.description}`);
    setCatalogOpen(false);
  };

  const effectiveCode = categoryCode.trim() || catalogQuery.trim();
  const models = useMemo(() => parseModelList(model), [model]);
  const modelProblem = modelListProblem(models);
  const canSearch = mode === 'catalog' ? effectiveCode.length >= 4 : models.length > 0 && modelProblem === null;

  const notifyResults = (res: StockSearchResult) => {
    if (res.items.length === 0) {
      notify(t('qcode.stockSearch.empty'), { tone: 'warning' });
      return;
    }
    notify(t('qcode.stockSearch.found', { n: res.items.length }));
    const missing = res.models_without_results ?? [];
    if (missing.length > 0) {
      notify(t('qcode.stockSearch.modelsNotFound', { models: missing.join(', ') }), { tone: 'warning' });
    }
  };

  const handleSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const token = getToken();
    if (!token) {
      notify(t('qcode.stockSearch.failed', { reason: t('qcode.notSignedIn') }), { tone: 'warning' });
      return;
    }
    if (mode === 'catalog' && effectiveCode.length < 4) {
      notify(t('qcode.stockSearch.needCategory'), { tone: 'warning' });
      return;
    }
    if (mode === 'model' && !canSearch) {
      notify(t(modelProblem ?? 'qcode.stockSearch.needModel', { max: MAX_SEARCH_MODELS }), { tone: 'warning' });
      return;
    }

    setCatalogOpen(false);
    setLoading(true);
    try {
      const res = await itemsApi.stockSearch(
        token,
        mode === 'catalog'
          ? {
              category_code: effectiveCode.toUpperCase(),
              category_desc: categoryDesc.trim(),
              stock_only: stockOnly,
            }
          : {
              models,
              stock_only: stockOnly,
            },
      );
      onResults(res.items);
      notifyResults(res);
    } catch (err) {
      notify(itemErrorText(t, err), { tone: 'warning' });
    } finally {
      setLoading(false);
    }
  };

  const stockOnlyBox = (
    <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer select-none whitespace-nowrap shrink-0">
      <input
        type="checkbox"
        checked={stockOnly}
        onChange={(e) => setStockOnly(e.target.checked)}
        className="rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-500"
      />
      <span>{t('qcode.stockSearch.stockOnly')}</span>
    </label>
  );

  if (mode === 'model') {
    return (
      <ListSearchInput
        value={model}
        onChange={setModel}
        entries={models}
        formatLines={modelLines}
        inlineSeparator=", "
        onSearch={() => void handleSearch()}
        blockedReason={modelProblem ? t(modelProblem, { max: MAX_SEARCH_MODELS }) : null}
        loading={loading}
        placeholder={t('qcode.stockSearch.modelPlaceholder')}
        label={t('qcode.stockSearch.modelLabel')}
        countText={t('qcode.stockSearch.validModels', { n: models.length, max: MAX_SEARCH_MODELS })}
      >
        {stockOnlyBox}
      </ListSearchInput>
    );
  }

  return (
    <form onSubmit={(e) => void handleSearch(e)} className="flex flex-wrap sm:flex-nowrap items-center gap-2 text-xs">
      <div className="flex-1 min-w-[160px] relative" ref={comboRef}>
        <input
          aria-label={t('qcode.stockSearch.categoryLabel')}
          type="text"
          value={catalogQuery}
          onFocus={() => categories.length > 0 && setCatalogOpen(true)}
          onChange={(e) => {
            setCatalogQuery(e.target.value);
            setCategoryCode('');
            setCategoryDesc('');
            if (categories.length > 0) setCatalogOpen(true);
          }}
          placeholder={t('qcode.stockSearch.categoryPlaceholder')}
          className={`${INPUT_CLASS} font-mono`}
          autoComplete="off"
        />
        {catalogOpen && categories.length > 0 && (
          <ul
            role="listbox"
            className="absolute z-30 left-0 right-0 mt-1 max-h-60 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg py-1 text-xs"
          >
            {filteredCategories.length === 0 ? (
              <li className="px-3 py-2 text-slate-500 dark:text-slate-400">
                {t('qcode.stockSearch.noCatalogMatch')}
              </li>
            ) : (
              filteredCategories.map((c) => (
                <li key={c.code}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={categoryCode === c.code}
                    onClick={() => handleSelectCategory(c)}
                    className={`w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-blue-50 dark:hover:bg-blue-950/50 ${
                      categoryCode === c.code ? 'bg-blue-50/70 dark:bg-blue-950/40 font-semibold' : ''
                    }`}
                  >
                    <span className="font-mono text-slate-800 dark:text-slate-100 shrink-0">{c.code}</span>
                    <span className="text-slate-500 dark:text-slate-400 truncate">{c.description}</span>
                  </button>
                </li>
              ))
            )}
          </ul>
        )}
      </div>

      <button
          type="button"
          disabled={categoriesLoading}
          onClick={() => void handleLoadCategories()}
          title={t('qcode.stockSearch.loadCategories')}
          aria-label={t('qcode.stockSearch.loadCategories')}
          className="inline-flex items-center justify-center w-8 h-8 shrink-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5${categoriesLoading ? ' animate-spin' : ''}`} />
        </button>

      {stockOnlyBox}

      <button type="submit" disabled={loading || !canSearch} className={`${SEARCH_BTN_CLASS} shrink-0`}>
        {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
        {loading ? t('qcode.stockSearch.searching') : t('common.search')}
      </button>
    </form>
  );
};
