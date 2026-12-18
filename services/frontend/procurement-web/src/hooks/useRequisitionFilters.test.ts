import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useRequisitionFilters } from './useRequisitionFilters';

const render = (defaultProcess: string) =>
  renderHook(({ process }) => useRequisitionFilters([], new Set(), { link: null, canReview: false, defaultProcess: process }), {
    initialProps: { process: defaultProcess },
  });

describe('useRequisitionFilters: engineer process', () => {
  it('follows the header process when it changes, after a pick on the screen', () => {
    const { result, rerender } = render('P1');
    act(() => result.current.setEngineerProcess('P2'));
    expect(result.current.engineerProcess).toBe('P2');
    rerender({ process: 'P3' });
    expect(result.current.engineerProcess).toBe('P3');
  });
});
