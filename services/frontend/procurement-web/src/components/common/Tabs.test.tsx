import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Tabs } from './Tabs';

describe('Tabs', () => {
  afterEach(cleanup);

  it('scrolls the tab bar sideways only, so no vertical scrollbar shows beside the tabs', () => {
    const tabs = [{ id: 'a' as const, label: 'A' }, { id: 'b' as const, label: 'B' }];
    const { rerender } = render(<Tabs tabs={tabs} active="a" onChange={() => undefined} />);
    expect(screen.getByRole('tablist').className).toMatch(/overflow-x-auto overflow-y-hidden/);
    rerender(<Tabs tabs={tabs} active="a" onChange={() => undefined} actions={<button type="button">Export</button>} />);
    expect(screen.getByRole('tablist').className).toMatch(/overflow-x-auto overflow-y-hidden/);
    // The tabs stay inside the bar: none hangs below it.
    for (const tab of screen.getAllByRole('tab')) expect(tab.className).not.toMatch(/-mb-px/);
  });

  it('shows what comes before a tab outside the tab itself', () => {
    const tabs = [{ id: 'a' as const, label: 'A', before: <span data-testid="lead">↳</span> }, { id: 'b' as const, label: 'B' }];
    render(<Tabs tabs={tabs} active="a" onChange={() => undefined} />);
    const lead = screen.getByTestId('lead');
    expect(lead.closest('[role="tab"]')).toBeNull();
    expect(lead.nextElementSibling?.textContent).toBe('A');
  });
});
