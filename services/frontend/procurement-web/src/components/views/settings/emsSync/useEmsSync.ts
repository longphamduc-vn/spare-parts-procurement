import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../../../context/AuthContext';
import {
  emsPoApi,
  type EmsSource,
  type EmsSyncOverview,
  type EmsSyncSettings,
  type EmsSyncTrigger,
} from '../../../../services/emsPoApi';

const POLL_MS = 3000;

/**
 * The EMS PO sync as procurement-api stores it: month blocks, runs, settings and the running job.
 * Reading it calls no EMS; a run starts only from a click (`start`). Failures of the actions are
 * thrown to the caller, which shows them; a failed read is kept in `loadError`.
 */
export function useEmsSync() {
  const { getToken } = useAuth();
  // getToken must stay the same function between renders, else the first read repeats.
  const [overview, setOverview] = useState<EmsSyncOverview | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);

  const token = useCallback(() => {
    const value = getToken();
    if (!value) throw new Error('Not signed in to procurement-api.');
    return value;
  }, [getToken]);

  const reload = useCallback(async () => {
    setOverview(await emsPoApi.overview(token()));
    setLoadError(null);
  }, [token]);

  // Signed out, token() throws: the screen shows that instead of loading forever.
  useEffect(() => {
    reload().catch(setLoadError);
  }, [reload]);

  // While a run goes on, follow it; the last read after it ends shows the final grid.
  const running = overview?.status.running ?? false;
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => void reload().catch(setLoadError), POLL_MS);
    return () => window.clearInterval(timer);
  }, [running, reload]);

  const start = useCallback(
    async (trigger: EmsSyncTrigger, blocks: { source: EmsSource; month: string }[] = []) => {
      const status = await emsPoApi.start(token(), trigger, blocks);
      setOverview((prev) => (prev ? { ...prev, status } : prev));
    },
    [token],
  );

  const stop = useCallback(async () => {
    const status = await emsPoApi.stop(token());
    setOverview((prev) => (prev ? { ...prev, status } : prev));
  }, [token]);

  const saveSettings = useCallback(
    async (settings: EmsSyncSettings) => {
      const config = await emsPoApi.saveSettings(token(), overview?.config.version ?? null, settings);
      setOverview((prev) => (prev ? { ...prev, config } : prev));
    },
    [token, overview?.config.version],
  );

  return { overview, loadError, reload, start, stop, saveSettings };
}

export type EmsSync = ReturnType<typeof useEmsSync>;
