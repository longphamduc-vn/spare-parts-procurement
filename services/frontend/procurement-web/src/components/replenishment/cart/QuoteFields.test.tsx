import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { LineKindSwitch, QuoteRequestFields } from './QuoteFields';
import type { PurchasePrepItem } from '../../../types/replenishment';

vi.mock('../../../context/LanguageContext', async () => {
  const { translator } = await import('../../../i18n/translate');
  return { useLanguage: () => ({ language: 'en', t: translator('en') }) };
});

const line = { id: 'l1', itemCode: 'QA', team: 'T1', quantity: 1, source: 'MANUAL', addedBy: 'E1', addedAt: '', purpose: 'QUOTE_ONLY' } as PurchasePrepItem;

describe('QuoteFields', () => {
  afterEach(cleanup);

  it('switches a line between purchase and quote only', () => {
    const onChange = vi.fn();
    render(<LineKindSwitch value={undefined} onChange={onChange} />);
    expect(screen.getByRole('button', { name: 'Purchase' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Quote only' }));
    expect(onChange).toHaveBeenCalledWith('QUOTE_ONLY');
  });

  it('asks why the price is needed and by when, marking what blocks', () => {
    const onChange = vi.fn();
    const issues = [{ level: 'BLOCK' as const, field: 'quotePurpose' as const, message: 'Say why the price is asked for', key: 'quoteOnly.issue.purposeRequired' }];
    render(<QuoteRequestFields idPrefix="x" line={line} onChange={onChange} issuesOf={(f) => issues.filter((i) => i.field === f)} />);
    expect(screen.getByLabelText(/Why the price is asked for/).getAttribute('aria-invalid')).toBe('true');
    fireEvent.change(screen.getByLabelText(/Why the price is asked for/), { target: { value: 'NEW_MODEL' } });
    expect(onChange).toHaveBeenCalledWith({ quotePurpose: 'NEW_MODEL' });
    fireEvent.change(screen.getByLabelText(/Price needed by/), { target: { value: '2027-01-31' } });
    expect(onChange).toHaveBeenCalledWith({ quoteDueDate: '2027-01-31' });
  });
});
