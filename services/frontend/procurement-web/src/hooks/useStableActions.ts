import { useMemo, useRef } from 'react';

type AnyFunction = (...args: never[]) => unknown;

/**
 * The same object every render, whose functions call the latest ones given. A context of
 * actions built with it never changes, so components that only call actions do not re-render
 * when the data changes.
 */
export function useStableActions<T extends { [K in keyof T]: AnyFunction }>(actions: T): T {
  const latest = useRef(actions);
  latest.current = actions;
  // The keys are fixed by the provider's code, so the first render's keys are all of them.
  return useMemo(() => {
    const stable: Record<string, (...args: unknown[]) => unknown> = {};
    for (const key of Object.keys(latest.current)) {
      stable[key] = (...args) => (latest.current as unknown as Record<string, (...a: unknown[]) => unknown>)[key](...args);
    }
    return stable as unknown as T;
  }, []);
}
