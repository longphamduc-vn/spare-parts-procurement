import React, { useCallback, useEffect, useState } from 'react';
import { CloudDownload, Loader2, Search, X } from 'lucide-react';
import { useAuth } from '../../../../context/AuthContext';
import { useLanguage } from '../../../../context/LanguageContext';
import { itemsApi, MAX_LOOKUP, parseCodes, type CatalogItem, type ItemCategory } from '../../../../services/itemsApi';
import { itemErrorText } from '../../../../utils/itemSync';
import { BTN_PRIMARY, BTN_SECONDARY, CARD, INPUT, Message, TD, TH } from './ui';

const PAGE = 100;

/**
 * The stored catalogue: search (never asks EMS), filter by category, and add pasted Q-codes the
 * catalogue lacks (asked from EMS once).
 */
export const CatalogBrowser: React.FC<{ categories: ItemCategory[] }> = ({ categories }) => {
  const { getToken } = useAuth();
  const { t } = useLanguage();

  const [query, setQuery] = useState('');
  const [applied, setApplied] = useState('');
  const [categoryCode, setCategoryCode] = useState('');
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<CatalogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [codesText, setCodesText] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const token = getToken();
    if (!token) {
      setError(t('items.noSession', 'Not signed in to procurement-api.'));
      return;
    }
    setLoading(true);
    try {
      const res = await itemsApi.search(token, {
        q: applied,
        categoryCode: categoryCode || undefined,
        limit: PAGE,
        offset: page * PAGE,
      });
      setRows(res.items);
      setTotal(res.total);
      setError(null);
    } catch (err) {
      setError(itemErrorText(t, err));
    } finally {
      setLoading(false);
    }
  }, [getToken, applied, categoryCode, page, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const codes = parseCodes(codesText);
  const lookup = async () => {
    const token = getToken();
    if (!token || codes.length === 0) return;
    if (codes.length > MAX_LOOKUP) {
      setError(t('items.tooMany', 'At most {{n}} Q-codes at a time.', { n: String(MAX_LOOKUP) }));
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const res = await itemsApi.lookup(token, codes);
      setError(null);
      const params = {
        added: String(res.fetched.length),
        known: String(res.items.length - res.fetched.length),
        missing: res.not_found.join(', '),
      };
      setNotice(
        res.not_found.length
          ? t('items.lookupDoneMissing', 'Added from EMS: {{added}}. Already in the catalogue: {{known}}. Not found in EMS: {{missing}}', params)
          : t('items.lookupDone', 'Added from EMS: {{added}}. Already in the catalogue: {{known}}.', params),
      );
      setCodesText(res.not_found.join('\n'));
      await load();
    } catch (err) {
      setError(itemErrorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  const pages = Math.max(1, Math.ceil(total / PAGE));
  const hasFilter = Boolean(applied || categoryCode);

  return (
    <div className="space-y-3">
      <div className={`${CARD} p-3 space-y-3`}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(0);
            setApplied(query.trim());
          }}
          className="flex flex-wrap items-center gap-2"
        >
          <div className="relative flex-1 min-w-[220px]">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label={t('items.search', 'Search the catalogue (code, description, maker, model)')}
              placeholder={t('items.searchPlaceholder', 'Search code, description, maker, model...')}
              className={`${INPUT} w-full pl-8`}
            />
          </div>
          <select
            value={categoryCode}
            aria-label={t('items.category', 'Category')}
            onChange={(e) => {
              setCategoryCode(e.target.value);
              setPage(0);
            }}
            className={`${INPUT} w-64 max-w-full`}
          >
            <option value="">{t('items.allCategories', 'All categories')}</option>
            {categories.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} — {c.description}
                {c.item_count !== null ? ` (${c.item_count})` : ''}
              </option>
            ))}
          </select>
          <button type="submit" className={`${BTN_SECONDARY} inline-flex items-center gap-1.5`}>
            <Search className="h-3.5 w-3.5" /> {t('common.search', 'Search')}
          </button>
          {hasFilter && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setApplied('');
                setCategoryCode('');
                setPage(0);
              }}
              className={`${BTN_SECONDARY} inline-flex items-center gap-1`}
            >
              <X className="h-3.5 w-3.5" /> {t('items.clearFilter', 'Clear filter')}
            </button>
          )}
          <button
            type="button"
            onClick={() => setAddOpen((v) => !v)}
            aria-expanded={addOpen}
            className={`${BTN_SECONDARY} inline-flex items-center gap-1.5 ml-auto`}
          >
            <CloudDownload className="h-3.5 w-3.5" /> {t('items.addQCodes', 'Add Q-codes')}
          </button>
        </form>

        {addOpen && (
          <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-3">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t('items.addCodes', 'Add Q-codes from EMS (only codes not in the catalogue are asked)')}
            </p>
            <textarea
              value={codesText}
              onChange={(e) => setCodesText(e.target.value)}
              rows={3}
              aria-label={t('items.addQCodes', 'Add Q-codes')}
              placeholder="QCAC06726, QCAF97636"
              className={`${INPUT} h-auto w-full py-1.5 font-mono`}
            />
            <button
              type="button"
              onClick={() => void lookup()}
              disabled={busy || codes.length === 0}
              title={codes.length === 0 ? t('items.pasteFirst', 'Paste Q-codes first.') : undefined}
              className={`${BTN_PRIMARY} inline-flex items-center gap-1.5`}
            >
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {t('items.lookup', 'Look up')} ({codes.length})
            </button>
          </div>
        )}
      </div>

      {error && <Message tone="error">{error}</Message>}
      {notice && <Message tone="success">{notice}</Message>}

      <div className={`${CARD} overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800">
            <thead>
              <tr>
                <th className={TH}>Item</th>
                <th className={TH}>Item Desc</th>
                <th className={TH}>Catalog Group</th>
                <th className={TH}>Maker</th>
                <th className={TH}>Model</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {rows.map((r) => (
                <tr key={r.item} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <td className={`${TD} font-mono tabular-nums whitespace-nowrap font-semibold text-slate-900 dark:text-slate-100`}>{r.item}</td>
                  <td className={`${TD} max-w-xl`}><span className="line-clamp-2" title={r.item_desc}>{r.item_desc}</span></td>
                  <td className={`${TD} whitespace-nowrap`}>{r.catalog_group}</td>
                  <td className={TD}>{r.maker}</td>
                  <td className={TD}>{r.model}</td>
                </tr>
              ))}
              {!loading && rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    {hasFilter
                      ? t('items.emptyFiltered', 'No item matches the search or category.')
                      : t('items.emptyCatalogue', 'The catalogue is empty. Crawl categories from EMS, or add Q-codes.')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between border-t border-slate-200 dark:border-slate-800 px-3.5 py-2 text-xs text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5 font-medium">
            {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />}
            {t('items.total', '{{n}} items', { n: String(total) })}
          </span>
          <span className="flex items-center gap-1.5">
            <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)} className={BTN_SECONDARY}
              aria-label={t('items.prevPage', 'Previous page')}>
              ‹
            </button>
            <span className="min-w-[3.5rem] text-center font-mono tabular-nums">
              {page + 1} / {pages}
            </span>
            <button type="button" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)} className={BTN_SECONDARY}
              aria-label={t('items.nextPage', 'Next page')}>
              ›
            </button>
          </span>
        </div>
      </div>
    </div>
  );
};
