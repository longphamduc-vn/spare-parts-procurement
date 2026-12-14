import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Panel } from './Panel';

afterEach(cleanup);

describe('Panel', () => {
  it('is a card with a dark pair, plus the classes and attributes the screen adds', () => {
    render(
      <Panel className="p-4" aria-label="Results">
        Body
      </Panel>,
    );
    const panel = screen.getByRole('region', { name: 'Results' });
    expect(panel.tagName).toBe('SECTION');
    expect(panel.className).toBe('rounded-xl border border-slate-200 dark:border-slate-800 bg-surface dark:bg-slate-900 shadow-sm p-4');
    expect(panel.textContent).toBe('Body');
  });
});
