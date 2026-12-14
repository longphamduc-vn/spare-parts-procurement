import { useEffect, useState } from 'react';

/**
 * A counter that goes up every `ms` while the page is visible, and once when it becomes visible
 * again; null never ticks. Put it in a load's dependencies to reload on that rhythm.
 */
export function usePolling(ms: number | null): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (ms === null) return undefined;
    const bump = () => {
      if (document.visibilityState === 'visible') setTick((n) => n + 1);
    };
    const timer = window.setInterval(bump, ms);
    document.addEventListener('visibilitychange', bump);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', bump);
    };
  }, [ms]);
  return tick;
}
