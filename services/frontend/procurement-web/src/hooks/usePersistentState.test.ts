import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { usePersistentState } from './usePersistentState';

const createStorageMock = () => {
  let store: Record<string, string> = {};
  return {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => { store[k] = String(v); },
    removeItem: (k: string) => { delete store[k]; },
    clear: () => { store = {}; },
    key: (i: number) => Object.keys(store)[i] ?? null,
    get length() { return Object.keys(store).length; },
  };
};

const storageMock = createStorageMock();
Object.defineProperty(window, 'localStorage', { value: storageMock, writable: true });
Object.defineProperty(globalThis, 'localStorage', { value: storageMock, writable: true });

describe('usePersistentState', () => {
  beforeEach(() => localStorage.clear());

  it('does not write the default value until it changes', () => {
    const { result } = renderHook(() => usePersistentState('k1', [1, 2]));
    expect(result.current[0]).toEqual([1, 2]);
    expect(localStorage.getItem('k1')).toBeNull();

    act(() => result.current[1]((prev) => [...prev, 3]));
    expect(result.current[0]).toEqual([1, 2, 3]);
    expect(JSON.parse(localStorage.getItem('k1')!)).toEqual([1, 2, 3]);
  });

  it('restores previously stored values', () => {
    localStorage.setItem('k2', JSON.stringify({ a: 1 }));
    const { result } = renderHook(() => usePersistentState('k2', { a: 0 }));
    expect(result.current[0]).toEqual({ a: 1 });
  });

  it('falls back to the default on corrupt JSON', () => {
    localStorage.setItem('k3', '{not json');
    const { result } = renderHook(() => usePersistentState('k3', 'fallback'));
    expect(result.current[0]).toBe('fallback');
  });

  it('supports raw string storage', () => {
    localStorage.setItem('k4', 'lec-7');
    const { result } = renderHook(() => usePersistentState('k4', 'lec-1', { raw: true }));
    expect(result.current[0]).toBe('lec-7');
    act(() => result.current[1]('lec-2'));
    expect(localStorage.getItem('k4')).toBe('lec-2');
  });

  it('reset removes the stored copy and restores the default', () => {
    const { result } = renderHook(() => usePersistentState('k5', 1));
    act(() => result.current[1](5));
    expect(localStorage.getItem('k5')).toBe('5');
    act(() => result.current[2]());
    expect(result.current[0]).toBe(1);
    expect(localStorage.getItem('k5')).toBeNull();
  });
});
