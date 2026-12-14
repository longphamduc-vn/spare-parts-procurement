import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { LanguageProvider } from '../../context/LanguageContext';
import { NEXACRO_ITEMS_DB } from '../../data/nexacroItems';
import { NewRuleDialog } from './NewRuleDialog';

describe('NewRuleDialog', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('takes one code or a list, names the codes outside the catalog and continues with the known ones', () => {
    const [a, b] = Object.keys(NEXACRO_ITEMS_DB);
    const onNext = vi.fn();
    render(
      <LanguageProvider>
        <NewRuleDialog onNext={onNext} onClose={() => undefined} />
      </LanguageProvider>,
    );
    const next = screen.getByRole('button', { name: /Continue/ }) as HTMLButtonElement;
    expect(next.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Q-Code(s)'), { target: { value: `${a.toLowerCase()}, ${b}\nNOPE1` } });
    expect(screen.getByText('NOPE1 is not in the catalog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Continue (2)' }));
    expect(onNext).toHaveBeenCalledWith([a, b]);
  });
});
