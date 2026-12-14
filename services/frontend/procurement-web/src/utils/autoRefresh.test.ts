import { describe, expect, it } from 'vitest';
import { NO_AUTO_REFRESH, nextAutoRefresh } from './autoRefresh';

describe('nextAutoRefresh', () => {
  it('sends a new search once, in batches', () => {
    const first = nextAutoRefresh(['A', 'B', 'C'], ['A', 'B', 'C'], NO_AUTO_REFRESH, 2)!;
    expect(first.codes).toEqual(['A', 'B']);
    const second = nextAutoRefresh(['A', 'B', 'C'], ['A', 'B', 'C'], first.state, 2)!;
    expect(second.codes).toEqual(['C']);
    // Coming back or reloading the same list: nothing more.
    expect(nextAutoRefresh(['A', 'B', 'C'], ['A', 'B', 'C'], second.state, 2)).toBeNull();
  });

  it('starts over for a different list', () => {
    const done = nextAutoRefresh(['A'], ['A'], NO_AUTO_REFRESH, 50)!.state;
    expect(nextAutoRefresh(['A', 'B'], ['A', 'B'], done, 50)?.codes).toEqual(['A', 'B']);
  });

  it('never sends codes of the previous search still on screen', () => {
    expect(nextAutoRefresh(['B'], ['A'], NO_AUTO_REFRESH, 50)).toBeNull();
  });
});
