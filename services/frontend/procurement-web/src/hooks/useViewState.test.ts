import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { clearViewState, hasViewState, useViewState } from './useViewState';

/** What a page reload does to the view state: memory is gone, sessionStorage stays. */
function clearMemoryOnly() {
  const saved = Object.keys(sessionStorage).map((k) => [k, sessionStorage.getItem(k)!] as const);
  clearViewState();
  saved.forEach(([k, v]) => sessionStorage.setItem(k, v));
}

describe('useViewState', () => {
  it('keeps the value after unmount and forgets it on clear', () => {
    const first = renderHook(() => useViewState('t:codes', 'A'));
    act(() => first.result.current[1]('QCAB07457'));
    first.unmount();

    expect(hasViewState('t:codes')).toBe(true);
    const again = renderHook(() => useViewState('t:codes', 'A'));
    expect(again.result.current[0]).toBe('QCAB07457');

    again.unmount();
    clearViewState();
    expect(renderHook(() => useViewState('t:codes', 'A')).result.current[0]).toBe('A');
  });

  it('keeps a persisted value across a reload of the page, until sign-out', () => {
    clearViewState();
    const first = renderHook(() => useViewState('t:list', '', { persist: true }));
    act(() => first.result.current[1]('QCAB07457\nQCAC06726'));
    first.unmount();

    // A reload empties memory but not sessionStorage.
    clearMemoryOnly();
    expect(renderHook(() => useViewState('t:list', '', { persist: true })).result.current[0]).toBe('QCAB07457\nQCAC06726');

    clearViewState();
    expect(renderHook(() => useViewState('t:list', '', { persist: true })).result.current[0]).toBe('');
  });
});

