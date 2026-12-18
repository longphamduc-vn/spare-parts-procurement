import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useFollowedState } from './useFollowedState';

describe('useFollowedState', () => {
  it('starts from the source and keeps a local pick while the source stays', () => {
    const { result, rerender } = renderHook(({ source }) => useFollowedState(source), { initialProps: { source: 'T1' } });
    expect(result.current[0]).toBe('T1');
    act(() => result.current[1]('T2'));
    rerender({ source: 'T1' });
    expect(result.current[0]).toBe('T2');
  });

  it('goes back to the source when the source changes', () => {
    const { result, rerender } = renderHook(({ source }) => useFollowedState(source), { initialProps: { source: '' } });
    act(() => result.current[1]('T2'));
    rerender({ source: 'T1' });
    expect(result.current[0]).toBe('T1');
  });
});
