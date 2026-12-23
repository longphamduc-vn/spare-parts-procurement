import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const getToken = () => 'token';
const api = vi.hoisted(() => ({ stockSearch: vi.fn(), listCategories: vi.fn(), refreshCategories: vi.fn() }));
const notify = vi.fn();

vi.mock('../../../context/LanguageContext', async () => {
  const { translator } = await import('../../../i18n/translate');
  const t = translator('en');
  return { useLanguage: () => ({ language: 'en', t }) };
});
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ getToken }) }));
vi.mock('../../common/Toast', () => ({ useToast: () => notify }));
vi.mock('../../../services/itemsApi', () => ({ itemsApi: api }));

import { EmsStockSearchPanel } from './EmsStockSearchPanel';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const modelBox = () => screen.getByRole('textbox', { name: 'Maker model' });

describe('EmsStockSearchPanel by model', () => {
  it('sends every distinct model and names the ones EMS found nothing for', async () => {
    api.stockSearch.mockResolvedValueOnce({
      items: [{ item: 'QA' }, { item: 'QB' }],
      total: 2,
      models_without_results: ['ZZ-404'],
    });
    const onResults = vi.fn();
    render(<EmsStockSearchPanel mode="model" onResults={onResults} />);
    fireEvent.change(modelBox(), { target: { value: 'DD-1, ee-2; dd-1, ZZ-404' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search (3)' }));

    await waitFor(() => expect(onResults).toHaveBeenCalledWith([{ item: 'QA' }, { item: 'QB' }]));
    expect(api.stockSearch).toHaveBeenCalledWith('token', { models: ['DD-1', 'ee-2', 'ZZ-404'], stock_only: false });
    expect(notify).toHaveBeenCalledWith('Nothing found in EMS for: ZZ-404', { tone: 'warning' });
  });

  it('shows a pasted Excel column on one line, comma separated', () => {
    render(<EmsStockSearchPanel mode="model" onResults={vi.fn()} />);
    fireEvent.paste(modelBox(), { clipboardData: { getData: () => 'A-1\r\nSMC CDQ\r\n' } });
    expect((modelBox() as HTMLInputElement).value).toBe('A-1, SMC CDQ, ');
    expect((screen.getByRole('button', { name: 'Search (2)' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('keeps Search disabled while a model is shorter than 2 characters', () => {
    render(<EmsStockSearchPanel mode="model" onResults={vi.fn()} />);
    fireEvent.change(modelBox(), { target: { value: 'DD-1, x' } });
    expect((screen.getByRole('button', { name: 'Search (2)' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
