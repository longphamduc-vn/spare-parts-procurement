import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SelectionBar, selectionButton } from './SelectionBar';

vi.mock('../../context/LanguageContext', async () => {
  const { translator } = await import('../../i18n/translate');
  const t = translator('en');
  return { useLanguage: () => ({ language: 'en', t }) };
});

afterEach(cleanup);

describe('SelectionBar', () => {
  it('shows the count, the screen actions, then Clear', () => {
    const onClear = vi.fn();
    render(
      <SelectionBar count={3} onClear={onClear}>
        <button type="button" className={selectionButton.primary}>
          Approve
        </button>
      </SelectionBar>,
    );
    const bar = screen.getByRole('toolbar', { name: '3 selected' });
    const buttons = Array.from(bar.querySelectorAll('button')).map((b) => b.textContent);
    expect(buttons).toEqual(['Approve', 'Clear']);
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onClear).toHaveBeenCalledOnce();
  });
});
