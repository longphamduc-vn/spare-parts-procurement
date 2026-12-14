import { afterEach, describe, expect, it } from 'vitest';
import { readPersisted, writePersisted } from '../hooks/usePersistentState';
import { isSsoDataMode, setSsoDataMode, storageKey } from './dataMode';

// jsdom on this Node version exposes no usable localStorage (same mock as App.smoke.test.tsx).
const store: Record<string, string> = {};
const storageMock = {
  getItem: (k: string) => store[k] ?? null,
  setItem: (k: string, v: string) => {
    store[k] = String(v);
  },
  removeItem: (k: string) => {
    delete store[k];
  },
  clear: () => Object.keys(store).forEach((k) => delete store[k]),
};
Object.defineProperty(globalThis, 'localStorage', { value: storageMock, writable: true });

afterEach(() => {
  setSsoDataMode(false);
  localStorage.clear();
});

describe('data mode', () => {
  it('uses the plain storage keys outside SSO', () => {
    expect(isSsoDataMode()).toBe(false);
    expect(storageKey('k')).toBe('k');
  });

  it('has its own storage keys under SSO', () => {
    writePersisted('ops_procurement_teams_list', ['sample team']);
    setSsoDataMode(true);
    expect(storageKey('k')).toBe('sso:k');
    // The copy filled from the samples is not read under SSO.
    expect(readPersisted('ops_procurement_teams_list', () => [])).toEqual([]);
    writePersisted('ops_procurement_teams_list', ['real team']);
    expect(localStorage.getItem('sso:ops_procurement_teams_list')).toBe('["real team"]');
    setSsoDataMode(false);
    expect(readPersisted('ops_procurement_teams_list', () => [])).toEqual(['sample team']);
  });
});
