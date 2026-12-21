import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { LanguageProvider } from '../../../context/LanguageContext';
import type { LineCheck } from '../../../utils/purchasePrep';
import { ChecksCell } from './CartLineRow';

const renderIn = (language: 'en' | 'vi', check: LineCheck) => {
  const store: Record<string, string> = { app_language: language };
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => (store[k] = v),
    removeItem: (k: string) => delete store[k],
  });
  return render(
    <LanguageProvider>
      <ChecksCell check={check} />
    </LanguageProvider>,
  );
};

const check: LineCheck = {
  level: 'BLOCK',
  issues: [
    { level: 'BLOCK', field: 'demandType', message: 'Demand type is required', key: 'purchasePrep.issue.reasonRequired' },
    { level: 'BLOCK', field: 'lines', message: 'Select at least one line', key: 'purchasePrep.issue.linesRequired' },
    { level: 'WARN', field: 'item', message: 'No price: LEC requests a quotation before the monthly appraisal', key: 'purchasePrep.issue.noPrice' },
  ],
};

describe('ChecksCell', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('sums the checks up on one line and keeps every message in the tooltip', () => {
    const { container } = renderIn('en', check);
    expect(screen.getByText(/2 missing/)).toBeTruthy();
    expect(screen.getByText(/1 warning$/)).toBeTruthy();
    expect(container.firstElementChild?.getAttribute('title')).toContain('No price: LEC requests');
    expect(screen.queryByText(/quotation/)).toBeNull();
  });

  it('speaks Vietnamese, tooltip included', () => {
    const { container } = renderIn('vi', check);
    expect(screen.getByText(/Thiếu 2/)).toBeTruthy();
    expect(container.firstElementChild?.getAttribute('title')).toContain('Cần chọn loại mua');
  });

  it('says Ready when nothing is missing', () => {
    renderIn('en', { level: 'OK', issues: [] });
    expect(screen.getByText('Ready')).toBeTruthy();
  });
});
