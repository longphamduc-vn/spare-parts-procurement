import React, { useMemo, useState } from 'react';
import { AlertTriangle, ListRestart, Loader2, Play, Search, Square } from 'lucide-react';
import { useConfirm } from '../../../common/Confirm';
import { useLanguage } from '../../../../context/LanguageContext';
import type { CrawlMode, ItemCategory } from '../../../../services/itemsApi';
import { formatSyncTime, isStale, itemErrorText, syncProgressPercent } from '../../../../utils/itemSync';
import { BTN_DANGER, BTN_PRIMARY, BTN_SECONDARY, CARD, INPUT, Message, Pill, Stat, TD, TH } from './ui';
import type { ItemCrawl } from './useItemCrawl';

type Filter = 'all' | 'stale' | 'never' | 'failed' | 'excluded';
type State = 'excluded' | 'failed' | 'never' | 'stale' | 'fresh';

/** Minutes a crawl of `n` categories takes at least (the pause between categories). */
function estimateMinutes(n: number, intervalSeconds: number): number {
  return Math.max(1, Math.ceil((n * intervalSeconds) / 60));
}

/** The one state shown for a category, most important first. */
function stateOf(c: ItemCategory, excluded: boolean, staleHours: number): State {
  if (excluded) return 'excluded';
  if (c.last_error) return 'failed';
  if (!c.last_synced_at) return 'never';
  return isStale(c, staleHours) ? 'stale' : 'fresh';
}

/**
 * Crawl of the EMS catalogue, by hand: load the category list, then crawl the ticked categories,
 * the stale ones or all of them, with live progress and a stop button.
 */
export const CrawlPanel: React.FC<{ crawl: ItemCrawl }> = ({ crawl }) => {
  const { t } = useLanguage();
  const confirm = useConfirm();
  const { categories, status, config } = crawl;
  const settings = config?.settings;
  const running = Boolean(status?.running);
  const staleHours = settings?.stale_hours ?? 24;

  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const excluded = useMemo(() => new Set(settings?.excluded ?? []), [settings]);
  const states = useMemo(
    () => new Map(categories.map((c) => [c.code, stateOf(c, excluded.has(c.code), staleHours)])),
    [categories, excluded, staleHours],
  );
  const count = (wanted: State[]) => categories.filter((c) => wanted.includes(states.get(c.code) ?? 'fresh')).length;
  const staleCount = count(['failed', 'never', 'stale']);
  const crawlableCount = categories.length - count(['excluded']);
  const itemsCrawled = categories.reduce((sum, c) => sum + (c.item_count ?? 0), 0);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return categories.filter((c) => {
      const state = states.get(c.code);
      if (filter === 'stale' && !(state === 'failed' || state === 'never' || state === 'stale')) return false;
      if (filter !== 'all' && filter !== 'stale' && state !== filter) return false;
      return !q || c.code.toLowerCase().includes(q) || c.description.toLowerCase().includes(q);
    });
  }, [categories, states, filter, query]);

  const allShownChosen = shown.length > 0 && shown.every((c) => chosen.has(c.code));
  const toggleShown = () => {
    const next = new Set(chosen);
    shown.forEach((c) => (allShownChosen ? next.delete(c.code) : next.add(c.code)));
    setChosen(next);
  };
  const toggle = (code: string) => {
    const next = new Set(chosen);
    if (next.has(code)) next.delete(code);
    else next.add(code);
    setChosen(next);
  };

  const run = async (action: () => Promise<void>, done?: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
      if (done) setNotice(done);
    } catch (err) {
      setError(itemErrorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  const loadList = () =>
    run(crawl.refreshCategories, t('items.crawl.listLoaded', 'Category list read from EMS. Nothing was crawled yet.'));

  const startCrawl = async (mode: CrawlMode) => {
    const n = mode === 'selected' ? chosen.size : mode === 'stale' ? staleCount : crawlableCount;
    const ok = await confirm({
      title: t('items.crawl.confirmTitle', 'Crawl {{n}} categories from EMS?', { n: String(n) }),
      message: t('items.crawl.confirmMessage', 'This takes about {{min}} min at one category every {{sec}} s. You can stop it at any time.', {
        min: String(estimateMinutes(n, settings?.interval_seconds ?? 0)),
        sec: String(settings?.interval_seconds ?? 0),
      }),
      confirmLabel: t('items.crawl.start', 'Start crawl'),
    });
    if (!ok) return;
    await run(async () => {
      await crawl.start(mode, mode === 'selected' ? [...chosen] : []);
      if (mode === 'selected') setChosen(new Set());
    });
  };

  const busyTitle = running ? t('items.crawl.busy', 'A crawl is running.') : undefined;
  const loadButton = (primary: boolean) => (
    <button type="button" onClick={() => void loadList()} disabled={busy || running} title={busyTitle}
      className={`${primary ? BTN_PRIMARY : BTN_SECONDARY} inline-flex items-center gap-1.5`}>
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ListRestart className="h-3.5 w-3.5" />}
      {t('items.crawl.loadList', 'Load category list')}
    </button>
  );
  const messages = (
    <>
      {error && <Message tone="error" onClose={() => setError(null)} closeLabel={t('common.close', 'Close')}>{error}</Message>}
      {notice && <Message tone="success" onClose={() => setNotice(null)} closeLabel={t('common.close', 'Close')}>{notice}</Message>}
    </>
  );

  if (categories.length === 0) {
    return (
      <div className="space-y-3">
        {messages}
        <section className={`${CARD} px-6 py-10 text-center space-y-3`}>
          <ListRestart className="mx-auto h-8 w-8 text-slate-400" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{t('items.crawl.emptyTitle', 'Start with the category list')}</h3>
          <p className="mx-auto max-w-md text-xs text-slate-500 dark:text-slate-400">
            {t('items.crawl.emptyText', 'Read the list of item categories from EMS. It crawls no item: you then choose which categories to crawl.')}
          </p>
          {loadButton(true)}
        </section>
      </div>
    );
  }

  const filters: { id: Filter; label: string }[] = [
    { id: 'all', label: t('items.crawl.filterAll', 'All categories') },
    { id: 'stale', label: t('items.crawl.filterStale', 'Need a crawl') },
    { id: 'never', label: t('items.crawl.filterNever', 'Never crawled') },
    { id: 'failed', label: t('items.crawl.filterFailed', 'Failed') },
    { id: 'excluded', label: t('items.crawl.filterExcluded', 'Excluded') },
  ];

  return (
    <div className="space-y-3">
      {/* Summary */}
      <section className={CARD}>
        <div className="grid grid-cols-2 sm:grid-cols-5 divide-x divide-slate-100 dark:divide-slate-800">
          <Stat label={t('items.crawl.statCategories', 'Categories')} value={categories.length} />
          <Stat label={t('items.crawl.statFresh', 'Up to date')} value={count(['fresh'])} tone="success" />
          <Stat label={t('items.crawl.statStale', 'Need a crawl')} value={staleCount} tone={staleCount ? 'warning' : 'neutral'} />
          <Stat label={t('items.crawl.statFailed', 'Failed')} value={count(['failed'])} tone={count(['failed']) ? 'danger' : 'neutral'} />
          <Stat label={t('items.crawl.statItems', 'Items crawled')} value={itemsCrawled} />
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 dark:border-slate-800 px-4 py-2.5">
          {running && status ? (
            <RunningBar status={status} description={categories.find((c) => c.code === status.current_category)?.description ?? ''}
              onStop={() => void run(crawl.stop)} stopDisabled={busy} />
          ) : (
            <>
              <span className="flex-1 text-xs text-slate-500 dark:text-slate-400">
                {status?.finished_at
                  ? t('items.crawl.finished', 'Last crawl ({{at}}): {{done}}/{{total}} categories · {{items}} items', {
                      at: formatSyncTime(status.finished_at),
                      done: String(status.categories_done),
                      total: String(status.categories_total),
                      items: status.items_upserted.toLocaleString('en-US'),
                    })
                  : t('items.crawl.neverRun', 'No crawl has run since the server started.')}
              </span>
              {loadButton(false)}
            </>
          )}
        </div>
        {status?.last_error && (
          <div className="border-t border-slate-100 dark:border-slate-800 px-4 py-2">
            <Message tone="warning">{status.last_error}</Message>
          </div>
        )}
      </section>

      {messages}

      {/* Categories */}
      <section className={`${CARD} overflow-hidden`}>
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 p-3">
          <div className="relative w-64 max-w-full">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} className={`${INPUT} w-full pl-8`}
              aria-label={t('items.crawl.filterCategories', 'Filter by code or description')}
              placeholder={t('items.crawl.filterCategories', 'Filter by code or description')} />
          </div>
          <select value={filter} onChange={(e) => setFilter(e.target.value as Filter)} className={INPUT}
            aria-label={t('items.crawl.show', 'Show')}>
            {filters.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
          </select>
          {chosen.size > 0 && (
            <span className="text-xs text-slate-600 dark:text-slate-300">
              {t('items.crawl.selectedCount', '{{n}} ticked', { n: String(chosen.size) })}
              {' · '}
              <button type="button" onClick={() => setChosen(new Set())} className="font-semibold text-blue-600 dark:text-blue-400 hover:underline">
                {t('items.crawl.clearSelection', 'Clear')}
              </button>
            </span>
          )}
          <div className="ml-auto flex flex-wrap gap-2">
            <button type="button" onClick={() => void startCrawl('selected')} disabled={busy || running || chosen.size === 0}
              title={busyTitle ?? (chosen.size === 0 ? t('items.crawl.tickFirst', 'Tick categories in the list first.') : undefined)}
              className={`${BTN_PRIMARY} inline-flex items-center gap-1.5`}>
              <Play className="h-3.5 w-3.5" /> {t('items.crawl.crawlSelected', 'Crawl ticked ({{n}})', { n: String(chosen.size) })}
            </button>
            <button type="button" onClick={() => void startCrawl('stale')} disabled={busy || running || staleCount === 0}
              title={busyTitle ?? t('items.crawl.staleHint', 'Never crawled, failed, or older than {{h}} h; excluded categories are skipped.', { h: String(staleHours) })}
              className={BTN_SECONDARY}>
              {t('items.crawl.crawlStale', 'Crawl stale ({{n}})', { n: String(staleCount) })}
            </button>
            <button type="button" onClick={() => void startCrawl('all')} disabled={busy || running || crawlableCount === 0}
              title={busyTitle ?? t('items.crawl.allHint', 'Every category except the excluded ones.')}
              className={BTN_SECONDARY}>
              {t('items.crawl.crawlAll', 'Crawl all ({{n}})', { n: String(crawlableCount) })}
            </button>
          </div>
        </div>
        <div className="max-h-[60vh] overflow-auto">
          <table className="min-w-full">
            <thead className="sticky top-0 z-10">
              <tr>
                <th className={`${TH} w-10`}>
                  <input type="checkbox" checked={allShownChosen} onChange={toggleShown} disabled={shown.length === 0}
                    aria-label={t('items.crawl.tickShown', 'Tick every category shown')} />
                </th>
                <th className={`${TH} w-28`}>{t('items.crawl.code', 'Code')}</th>
                <th className={TH}>{t('items.crawl.description', 'Description')}</th>
                <th className={`${TH} w-24 text-right`}>{t('items.crawl.items', 'Items')}</th>
                <th className={`${TH} w-36`}>{t('items.crawl.lastCrawled', 'Last crawled')}</th>
                <th className={`${TH} w-32`}>{t('items.crawl.state', 'State')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {shown.map((c) => (
                <CategoryRow key={c.code} category={c} state={states.get(c.code) ?? 'fresh'} chosen={chosen.has(c.code)} onToggle={toggle} />
              ))}
              {shown.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                    {t('items.crawl.noneShown', 'No category matches the filter.')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

const RunningBar: React.FC<{
  status: NonNullable<ItemCrawl['status']>;
  description: string;
  onStop: () => void;
  stopDisabled: boolean;
}> = ({ status, description, onStop, stopDisabled }) => {
  const { t } = useLanguage();
  const percent = syncProgressPercent(status);
  return (
    <div className="flex w-full flex-wrap items-center gap-3" aria-live="polite">
      <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
      <div className="flex-1 min-w-[240px] space-y-1">
        <div className="flex flex-wrap items-baseline gap-x-2 text-xs">
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            {t('items.crawl.progress', 'Crawling {{done}}/{{total}} · {{items}} items', {
              done: String(status.categories_done + status.categories_failed),
              total: String(status.categories_total),
              items: status.items_upserted.toLocaleString('en-US'),
            })}
          </span>
          {status.current_category && (
            <span className="text-slate-500 dark:text-slate-400 truncate">
              <span className="font-mono">{status.current_category}</span> {description}
            </span>
          )}
          {status.categories_failed > 0 && (
            <span className="text-rose-700 dark:text-rose-400 font-semibold">
              {t('items.crawl.failedCount', '{{n}} failed', { n: String(status.categories_failed) })}
            </span>
          )}
        </div>
        <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
          <div className="h-full bg-blue-600 transition-all" style={{ width: `${percent}%` }} />
        </div>
      </div>
      <button type="button" onClick={onStop} disabled={stopDisabled} className={`${BTN_DANGER} inline-flex items-center gap-1`}>
        <Square className="h-3 w-3" /> {t('items.crawl.stop', 'Stop')}
      </button>
    </div>
  );
};

const STATE_TONE: Record<State, 'neutral' | 'success' | 'warning' | 'danger'> = {
  excluded: 'neutral',
  failed: 'danger',
  never: 'warning',
  stale: 'warning',
  fresh: 'success',
};
const STATE_LABEL: Record<State, string> = {
  excluded: 'Excluded',
  failed: 'Failed',
  never: 'Never crawled',
  stale: 'Stale',
  fresh: 'Up to date',
};
const STATE_KEY: Record<State, string> = {
  excluded: 'badgeExcluded',
  failed: 'badgeFailed',
  never: 'badgeNever',
  stale: 'badgeStale',
  fresh: 'badgeFresh',
};

const CategoryRow: React.FC<{
  category: ItemCategory;
  state: State;
  chosen: boolean;
  onToggle: (code: string) => void;
}> = ({ category: c, state, chosen, onToggle }) => {
  const { t } = useLanguage();
  return (
    <tr onClick={() => onToggle(c.code)}
      className={`cursor-pointer ${chosen ? 'bg-blue-50 dark:bg-blue-950/40' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'}`}>
      <td className={TD}>
        <input type="checkbox" checked={chosen} onChange={() => onToggle(c.code)} onClick={(e) => e.stopPropagation()} aria-label={c.code} />
      </td>
      <td className={`${TD} font-mono tabular-nums whitespace-nowrap font-semibold text-slate-900 dark:text-slate-100`}>{c.code}</td>
      <td className={TD}>{c.description}</td>
      <td className={`${TD} text-right font-mono tabular-nums`}>
        <span className="inline-flex items-center gap-1">
          {c.maybe_truncated && (
            <span title={t('items.crawl.badgeTruncated', 'May be incomplete')}>
              <AlertTriangle className="h-3.5 w-3.5 text-amber-700 dark:text-amber-400" aria-label={t('items.crawl.badgeTruncated', 'May be incomplete')} />
            </span>
          )}
          {c.item_count ?? '—'}
        </span>
      </td>
      <td className={`${TD} whitespace-nowrap font-mono tabular-nums text-slate-500 dark:text-slate-400`}>{formatSyncTime(c.last_synced_at)}</td>
      <td className={TD}>
        <Pill tone={STATE_TONE[state]} title={state === 'failed' ? c.last_error : undefined}>
          {t(`items.crawl.${STATE_KEY[state]}`, STATE_LABEL[state])}
        </Pill>
      </td>
    </tr>
  );
};
