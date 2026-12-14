import { storageKey } from '../data/dataMode';
import { Dispatch, SetStateAction, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { SERVER_CONFIG_KEYS, configStore } from '../services/configStore';

interface PersistOptions {
  /** Store the value as a plain string instead of JSON. */
  raw?: boolean;
}

/** Read a persisted value, falling back when storage is unavailable or corrupt. */
export function readPersisted<T>(key: string, fallback: () => T, raw = false): T {
  try {
    const saved = localStorage.getItem(storageKey(key));
    if (saved !== null) {
      return raw ? (saved as unknown as T) : (JSON.parse(saved) as T);
    }
  } catch {
    // Private mode, blocked storage or invalid JSON: use the default value.
  }
  return fallback();
}

/** Write a value; returns false when storage is unavailable or the quota is exceeded. */
export function writePersisted<T>(key: string, value: T, raw = false): boolean {
  try {
    localStorage.setItem(storageKey(key), raw ? String(value) : JSON.stringify(value));
    return true;
  } catch (err) {
    console.warn(`[storage] Could not persist "${key}":`, err);
    return false;
  }
}

/**
 * `useState` backed by localStorage.
 *
 * The value is only written after it has been changed through the setter, so
 * large defaults (e.g. the EM No master list) are not copied into storage on
 * first load. `reset()` restores the default and removes the stored copy.
 *
 * Shared settings (SERVER_CONFIG_KEYS) are kept by procurement-api once signed in: the value is
 * the server's (the default until it holds one) and changes are saved there (services/configStore.ts).
 */
export function usePersistentState<T>(
  key: string,
  defaultValue: T | (() => T),
  options: PersistOptions = {},
): [T, Dispatch<SetStateAction<T>>, () => void] {
  const raw = options.raw ?? false;
  const defaultRef = useRef(defaultValue);
  const getDefault = useCallback(
    () =>
      typeof defaultRef.current === 'function'
        ? (defaultRef.current as () => T)()
        : (defaultRef.current as T),
    [],
  );

  const [value, setValue] = useState<T>(() => readPersisted(key, getDefault, raw));
  const dirty = useRef(false);
  const configKey = SERVER_CONFIG_KEYS[key];
  const server = useSyncExternalStore(configStore.subscribe, () => (configKey ? configStore.entry(configKey) : undefined));
  const onServer = Boolean(configKey) && configStore.isActive;
  // Before the server holds a value: what the screen had (its default).
  const valueRef = useRef(value);
  valueRef.current = value;

  useEffect(() => {
    if (dirty.current) {
      writePersisted(key, value, raw);
    }
  }, [key, raw, value]);

  const set = useCallback<Dispatch<SetStateAction<T>>>((action) => {
    if (configKey && configStore.isActive) {
      const entry = configStore.entry(configKey);
      const prev = entry ? (entry.value as T) : valueRef.current;
      configStore.set(configKey, typeof action === 'function' ? (action as (p: T) => T)(prev) : action);
      return;
    }
    dirty.current = true;
    setValue(action);
  }, [configKey]);

  const reset = useCallback(() => {
    if (configKey && configStore.isActive) {
      configStore.set(configKey, getDefault());
      return;
    }
    dirty.current = false;
    try {
      localStorage.removeItem(storageKey(key));
    } catch {
      // ignore
    }
    setValue(getDefault());
  }, [key, getDefault, configKey]);

  return [onServer && server ? (server.value as T) : value, set, reset];
}
