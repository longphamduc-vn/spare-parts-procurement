import { Dispatch, SetStateAction, useEffect, useState } from 'react';

/**
 * State that outlives its component for the rest of the page session: a screen left for another
 * one (e.g. Q-Code verification -> requisition) finds its input and results again on return.
 * Kept in memory (gone on reload); with `persist` also in sessionStorage, so a reload of the tab
 * keeps it too. Both are cleared on sign-out.
 */
const store = new Map<string, unknown>();
const SESSION_PREFIX = 'view:';

function readSession<T>(key: string): { found: boolean; value?: T } {
  try {
    const saved = sessionStorage.getItem(SESSION_PREFIX + key);
    if (saved !== null) return { found: true, value: JSON.parse(saved) as T };
  } catch {
    // Blocked storage or invalid JSON: start from the initial value.
  }
  return { found: false };
}

export function useViewState<T>(
  key: string,
  initial: T | (() => T),
  options: { persist?: boolean } = {},
): [T, Dispatch<SetStateAction<T>>] {
  const persist = options.persist ?? false;
  const [value, setValue] = useState<T>(() => {
    if (store.has(key)) return store.get(key) as T;
    if (persist) {
      const saved = readSession<T>(key);
      if (saved.found) return saved.value as T;
    }
    return typeof initial === 'function' ? (initial as () => T)() : initial;
  });
  useEffect(() => {
    store.set(key, value);
    if (!persist) return;
    try {
      sessionStorage.setItem(SESSION_PREFIX + key, JSON.stringify(value));
    } catch {
      // Storage full or blocked: the value still lives in memory for this page.
    }
  }, [key, value, persist]);
  return [value, setValue];
}

/** Preset a view's state before it opens (another screen sends the user to a given tab). */
export function setViewState<T>(key: string, value: T): void {
  store.set(key, value);
}

/** True when the view already has saved state (it was opened before in this session). */
export function hasViewState(key: string): boolean {
  return store.has(key);
}

/** Forget every saved view state (on sign-out, so the next user starts clean). */
export function clearViewState(): void {
  store.clear();
  try {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith(SESSION_PREFIX)) sessionStorage.removeItem(k);
  } catch {
    // Blocked storage: nothing was kept there.
  }
}
