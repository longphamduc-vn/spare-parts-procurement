import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { PageToolbar } from './PageToolbar';

vi.mock('../../context/LanguageContext', async () => {
  const { translator } = await import('../../i18n/translate');
  const t = translator('en');
  return { useLanguage: () => ({ language: 'en', t }) };
});

afterEach(cleanup);

const tabs = [{ id: 'a' as const, label: 'Org' }, { id: 'b' as const, label: 'People' }];

describe('PageToolbar', () => {
  it('shows tabs, count, Reset and the actions in that order', () => {
    const onReset = vi.fn();
    const onChange = vi.fn();
    render(
      <PageToolbar
        tabs={tabs}
        active="a"
        onChange={onChange}
        count="2 of 5 items"
        onReset={onReset}
        actions={<button type="button">Export CSV</button>}
      />,
    );
    fireEvent.click(screen.getByRole('tab', { name: 'People' }));
    expect(onChange).toHaveBeenCalledWith('b');
    expect(screen.getByText('2 of 5 items')).toBeTruthy();
    const buttons = screen.getAllByRole('button').filter((b) => b.getAttribute('role') !== 'tab');
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(['Reset', 'Export CSV']);
    fireEvent.click(buttons[0]);
    expect(onReset).toHaveBeenCalledOnce();
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('draws the progress on the tab line and hides Reset and count when not given', () => {
    render(<PageToolbar tabs={tabs} active="a" progress={40} />);
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('40');
    expect(screen.queryByRole('button', { name: /Reset/ })).toBeNull();
  });
});
