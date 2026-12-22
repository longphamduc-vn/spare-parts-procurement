import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, RefreshCw, Search } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useLanguage } from '../../../context/LanguageContext';
import { itemsApi, type CatalogItem, type ItemCategory } from '../../../services/itemsApi';
import { itemErrorText } from '../../../utils/itemSync';
import { useToast } from '../../common/Toast';

export type UnifiedSearchMode = 'codes' | 'catalog' | 'model';

const INPUT_CLASS =
  'w-full px-2.5 py-1.5 h-8 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-surface dark:bg-slate-900 outline-none focus:ring-2 focus:ring-blue-500/30';

export const SEARCH_BTN_CLASS =
  'inline-flex items-center justify-center gap-1.5 min-w-[96px] px-3 py-1.5 h-8 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50 whitespace-nowrap tabular-nums';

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
      notify(t('qcode.stockSearch.failed', { reason: 'Not signed in' }), { tone: 'warning' });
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
  const canSearch = mode === 'catalog' ? effectiveCode.length >= 4 : model.trim().length >= 2;

  const handleSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const token = getToken();
    if (!token) {
      notify(t('qcode.stockSearch.failed', { reason: 'Not signed in' }), { tone: 'warning' });
      return;
    }
    if (mode === 'catalog' && effectiveCode.length < 4) {
      notify(t('qcode.stockSearch.needCategory'), { tone: 'warning' });
      return;
    }
    if (mode === 'model' && model.trim().length < 2) {
      notify(t('qcode.stockSearch.needModel'), { tone: 'warning' });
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
              model: model.trim(),
              stock_only: stockOnly,
            },
      );
      onResults(res.items);
      if (res.items.length === 0) {
        notify(t('qcode.stockSearch.empty'), { tone: 'warning' });
      } else {
        notify(t('qcode.stockSearch.found', { n: res.items.length }));
      }
    } catch (err) {
      notify(itemErrorText(t, err), { tone: 'warning' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleSearch(e)} className="space-y-2.5 text-xs">
      <div className="flex items-center gap-2">
        <div className="flex-1 min-w-0 relative" ref={comboRef}>
          {mode === 'catalog' ? (
            <>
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
            </>
          ) : (
            <input
              aria-label={t('qcode.stockSearch.modelLabel')}
              type="text"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder={t('qcode.stockSearch.modelPlaceholder')}
              className={`${INPUT_CLASS} font-mono`}
            />
          )}
        </div>

        {mode === 'catalog' && (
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
        )}
      </div>

      <div className="flex items-center justify-between gap-2">
        <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={stockOnly}
            onChange={(e) => setStockOnly(e.target.checked)}
            className="rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-500"
          />
          <span>{t('qcode.stockSearch.stockOnly')}</span>
        </label>

        <button type="submit" disabled={loading || !canSearch} className={SEARCH_BTN_CLASS}>
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
          {loading ? t('qcode.stockSearch.searching') : t('common.search')}
        </button>
      </div>
    </form>
  );
};
