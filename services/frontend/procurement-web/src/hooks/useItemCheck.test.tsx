import { describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { useItemCheck } from './useItemCheck';

const loadItems = vi.fn();
vi.mock('../context/ReplenishmentContext', () => ({ useOptionalReplenishment: () => ({ loadItems }) }));

describe('useItemCheck', () => {
  it('reads unknown codes once per list and reports while it runs', async () => {
    let finish: () => void = () => undefined;
    loadItems.mockImplementation(() => new Promise<void>((resolve) => (finish = resolve)));
    const { result, rerender } = renderHook(({ codes }) => useItemCheck(codes), { initialProps: { codes: ['QB', 'QA', 'QB'] } });
    expect(result.current.checking).toBe(true);
    expect(loadItems).toHaveBeenCalledWith(['QA', 'QB']);
    finish();
    await waitFor(() => expect(result.current.checking).toBe(false));
    rerender({ codes: ['QA', 'QB'] });
    expect(loadItems).toHaveBeenCalledTimes(1);
  });

  it('shows the error when the codes cannot be read, and does nothing for an empty list', async () => {
    loadItems.mockReset();
    loadItems.mockRejectedValue(new Error('offline'));
    const { result } = renderHook(() => useItemCheck(['QX']));
    await waitFor(() => expect(result.current.error).toBe('offline'));
    expect(renderHook(() => useItemCheck([])).result.current).toEqual({ checking: false, error: null });
    void React;
  });
});
