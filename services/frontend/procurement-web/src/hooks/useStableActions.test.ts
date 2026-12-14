import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useStableActions } from './useStableActions';

describe('useStableActions', () => {
  it('keeps the same object and calls the latest function', () => {
    const { result, rerender } = renderHook(({ n }) => useStableActions({ add: (x: number) => x + n }), {
      initialProps: { n: 1 },
    });
    const first = result.current;
    expect(first.add(1)).toBe(2);
    rerender({ n: 10 });
    expect(result.current).toBe(first);
    expect(first.add(1)).toBe(11);
  });
});
