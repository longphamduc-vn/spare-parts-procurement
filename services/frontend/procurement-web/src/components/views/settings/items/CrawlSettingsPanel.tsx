import React, { useEffect, useState } from 'react';
import { Plus, RotateCcw, Save, X } from 'lucide-react';
import { useLanguage } from '../../../../context/LanguageContext';
import type { CrawlSettings } from '../../../../services/itemsApi';
import { formatSyncTime, itemErrorText } from '../../../../utils/itemSync';
import { BTN_PRIMARY, BTN_SECONDARY, CARD, INPUT, Message } from './ui';
import type { ItemCrawl } from './useItemCrawl';

type NumberField = Exclude<keyof CrawlSettings, 'excluded'>;

/** Same limits as procurement-api (item_sync.CRAWL_LIMITS). */
const FIELDS: { key: NumberField; label: string; hint: string; unit: string; min: number; max: number; step: number }[] = [
  { key: 'interval_seconds', label: 'Pause between two categories', hint: 'Spares EMS; 0 to 60.', unit: 's', min: 0, max: 60, step: 0.5 },
  { key: 'stale_hours', label: 'A category is stale after', hint: 'Used by "Crawl stale"; 1 to 2160.', unit: 'h', min: 1, max: 2160, step: 1 },
  { key: 'max_consecutive_errors', label: 'Stop after errors in a row', hint: '1 to 50.', unit: '', min: 1, max: 50, step: 1 },
  { key: 'row_cap', label: 'Rows EMS returns at most per category', hint: 'A category that reaches it is marked "May be incomplete"; 0 = no known limit.', unit: '', min: 0, max: 1000000, step: 1 },
];

/** Crawl settings an admin changes; saved on procurement-api and used by the next crawl. */
export const CrawlSettingsPanel: React.FC<{ crawl: ItemCrawl }> = ({ crawl }) => {
  const { t } = useLanguage();
  const { config, categories } = crawl;
  const [draft, setDraft] = useState<CrawlSettings | null>(config?.settings ?? null);
  const [toAdd, setToAdd] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (config) setDraft(config.settings);
  }, [config]);

  if (!config || !draft) {
    return <p className="text-xs text-slate-500 dark:text-slate-400">{t('items.settings.loading', 'Reading the crawl settings…')}</p>;
  }

  const invalid = FIELDS.filter((f) => !(draft[f.key] >= f.min && draft[f.key] <= f.max));
  const dirty = JSON.stringify(draft) !== JSON.stringify(config.settings);
  const descOf = new Map(categories.map((c) => [c.code, c.description]));

  const addExcluded = () => {
    const code = toAdd.trim().toUpperCase();
    if (code && !draft.excluded.includes(code)) setDraft({ ...draft, excluded: [...draft.excluded, code] });
    setToAdd('');
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await crawl.saveConfig(draft);
      setNotice(t('items.settings.saved', 'Saved. The next crawl uses these settings.'));
    } catch (err) {
      setError(itemErrorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={`${CARD} divide-y divide-slate-100 dark:divide-slate-800`}>
      <header className="flex flex-wrap items-center gap-2 px-5 py-3">
        <div className="flex-1">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{t('items.settings.title', 'Crawl settings')}</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {config.version === null
              ? t('items.settings.defaults', 'Not saved yet: the server defaults are used.')
              : t('items.settings.savedBy', 'Saved by {{who}} at {{at}}.', { who: config.updated_by, at: formatSyncTime(config.updated_at) })}
          </p>
        </div>
        <button type="button" onClick={() => setDraft(config.defaults)} disabled={busy}
          className={`${BTN_SECONDARY} inline-flex items-center gap-1.5`}>
          <RotateCcw className="h-3.5 w-3.5" /> {t('items.settings.resetDefaults', 'Back to defaults')}
        </button>
        <button type="button" onClick={() => void save()} disabled={busy || !dirty || invalid.length > 0}
          title={invalid.length ? t('items.settings.fixFirst', 'Fix the values out of range first.') : !dirty ? t('items.settings.noChange', 'Nothing changed.') : undefined}
          className={`${BTN_PRIMARY} inline-flex items-center gap-1.5`}>
          <Save className="h-3.5 w-3.5" /> {t('common.save', 'Save')}
        </button>
      </header>

      {(error || notice) && (
        <div className="px-5 py-3">
          {error && <Message tone="error">{error}</Message>}
          {notice && <Message tone="success">{notice}</Message>}
        </div>
      )}

      {FIELDS.map((f) => {
        const bad = invalid.includes(f);
        const changed = draft[f.key] !== config.defaults[f.key];
        return (
          <div key={f.key} className="grid gap-2 px-5 py-3 sm:grid-cols-[18rem_1fr] sm:items-center">
            <label htmlFor={`crawl-${f.key}`} className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              {t(`items.settings.${f.key}`, f.label)}
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                id={`crawl-${f.key}`}
                type="number"
                min={f.min}
                max={f.max}
                step={f.step}
                value={draft[f.key]}
                onChange={(e) => setDraft({ ...draft, [f.key]: Number(e.target.value) })}
                aria-invalid={bad}
                className={`${INPUT} w-28 text-right font-mono tabular-nums ${bad ? 'border-rose-500 dark:border-rose-500' : ''}`}
              />
              {f.unit && <span className="text-xs text-slate-500 dark:text-slate-400">{t(`items.settings.unit_${f.unit}`, f.unit)}</span>}
              <span className={`text-[11px] ${bad ? 'text-rose-700 dark:text-rose-400' : 'text-slate-500 dark:text-slate-400'}`}>
                {t(`items.settings.${f.key}Hint`, f.hint)}
                {changed && ` ${t('items.settings.defaultIs', 'Default: {{v}}.', { v: String(config.defaults[f.key]) })}`}
              </span>
            </div>
          </div>
        );
      })}

      <div className="grid gap-2 px-5 py-3 sm:grid-cols-[18rem_1fr]">
        <div>
          <label htmlFor="crawl-excluded" className="text-xs font-semibold text-slate-700 dark:text-slate-200">
            {t('items.settings.excluded', 'Excluded categories')}
          </label>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {t('items.settings.excludedHint', '"Crawl stale" and "Crawl all" skip them; a ticked category is still crawled.')}
          </p>
        </div>
        <div className="space-y-2">
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); addExcluded(); }}>
            <input id="crawl-excluded" list="crawl-category-codes" value={toAdd} onChange={(e) => setToAdd(e.target.value)}
              placeholder={t('items.settings.addExcluded', 'Category code, e.g. QCAK0203')} className={`${INPUT} w-64 font-mono`} />
            <datalist id="crawl-category-codes">
              {categories.map((c) => <option key={c.code} value={c.code}>{c.description}</option>)}
            </datalist>
            <button type="submit" disabled={!toAdd.trim()} className={`${BTN_SECONDARY} inline-flex items-center gap-1`}>
              <Plus className="h-3.5 w-3.5" /> {t('items.settings.add', 'Add')}
            </button>
          </form>
          {draft.excluded.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">{t('items.settings.noneExcluded', 'No category is excluded.')}</p>
          ) : (
            <ul className="flex flex-wrap gap-1.5">
              {draft.excluded.map((code) => (
                <li key={code} className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] ${
                  descOf.has(code)
                    ? 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    : 'border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-300'
                }`} title={descOf.get(code) ?? t('items.settings.unknownCode', 'Not in the category list')}>
                  <span className="font-mono font-semibold">{code}</span>
                  {descOf.get(code) && <span className="text-slate-500 dark:text-slate-400">{descOf.get(code)}</span>}
                  <button type="button" onClick={() => setDraft({ ...draft, excluded: draft.excluded.filter((c) => c !== code) })}
                    aria-label={t('items.settings.removeExcluded', 'Remove {{code}}', { code })} className="ml-0.5 hover:text-rose-700 dark:hover:text-rose-400">
                    <X className="h-3 w-3" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
};
