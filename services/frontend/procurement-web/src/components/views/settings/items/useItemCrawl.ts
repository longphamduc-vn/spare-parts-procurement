import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../../../context/AuthContext';
import {
  itemsApi,
  type CrawlConfig,
  type CrawlMode,
  type CrawlSettings,
  type ItemCategory,
  type ItemSyncStatus,
} from '../../../../services/itemsApi';

const POLL_MS = 3000;

/**
 * State of the EMS catalogue crawl: the stored categories, the crawl job and the crawl settings.
 * Nothing starts by itself: every EMS call follows a click (`refreshCategories`, `start`).
 * Failures are thrown to the caller, which shows them.
 */
export function useItemCrawl(canCrawl: boolean) {
  const { getToken } = useAuth();
  const [categories, setCategories] = useState<ItemCategory[]>([]);
  const [status, setStatus] = useState<ItemSyncStatus | null>(null);
  const [config, setConfig] = useState<CrawlConfig | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const wasRunning = useRef(false);

  const token = useCallback(() => {
    const value = getToken();
    if (!value) throw new Error('Not signed in to procurement-api.');
    return value;
  }, [getToken]);

  const reloadCategories = useCallback(async () => {
    setCategories((await itemsApi.listCategories(token())).categories);
  }, [token]);

  const reloadConfig = useCallback(async () => {
    setConfig(await itemsApi.crawlSettings(token()));
  }, [token]);

  // Read what is stored (no EMS call): categories for everyone, job and settings for crawlers.
  useEffect(() => {
    if (!getToken()) return;
    const reads: Promise<unknown>[] = [reloadCategories()];
    if (canCrawl) {
      reads.push(
        itemsApi.syncStatus(token()).then((st) => {
          setStatus(st);
          wasRunning.current = st.running;
        }),
        reloadConfig(),
      );
    }
    Promise.all(reads).then(() => setLoadError(null), setLoadError);
  }, [canCrawl, getToken, token, reloadCategories, reloadConfig]);

  // While a crawl runs, follow it; when it ends, read the categories again.
  useEffect(() => {
    if (!canCrawl || !status?.running) return;
    const timer = window.setInterval(() => {
      itemsApi.syncStatus(token()).then(
        (st) => {
          setStatus(st);
          if (wasRunning.current && !st.running) void reloadCategories().catch(setLoadError);
          wasRunning.current = st.running;
          setLoadError(null);
        },
        setLoadError,
      );
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [canCrawl, status?.running, token, reloadCategories]);

  const refreshCategories = useCallback(async () => {
    setCategories((await itemsApi.refreshCategories(token())).categories);
  }, [token]);

  const start = useCallback(
    async (mode: CrawlMode, codes: string[] = []) => {
      const st = await itemsApi.startSync(token(), mode, codes);
      setStatus(st);
      wasRunning.current = st.running;
    },
    [token],
  );

  const stop = useCallback(async () => {
    setStatus(await itemsApi.stopSync(token()));
  }, [token]);

  const saveConfig = useCallback(
    async (settings: CrawlSettings) => {
      try {
        setConfig(await itemsApi.saveCrawlSettings(token(), config?.version ?? null, settings));
      } catch (err) {
        await reloadConfig().catch(() => undefined);
        throw err;
      }
    },
    [token, config?.version, reloadConfig],
  );

  return {
    categories,
    status,
    config,
    loadError,
    reloadCategories,
    refreshCategories,
    start,
    stop,
    saveConfig,
  };
}

export type ItemCrawl = ReturnType<typeof useItemCrawl>;
