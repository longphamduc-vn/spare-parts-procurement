import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { itemsApi, type CatalogItem } from '../services/itemsApi';
import { useQCodeEmsData } from './useQCodeEmsData';

const notify = vi.fn();
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ getToken: () => 't' }) }));
vi.mock('../context/LanguageContext', () => ({ useLanguage: () => ({ language: 'en' }) }));
vi.mock('../components/common/Toast', () => ({ useToast: () => notify }));
vi.mock('../data/dataMode', async (orig) => ({ ...(await orig<typeof import('../data/dataMode')>()), isSsoDataMode: () => true }));

describe('useQCodeEmsData', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });

  it('reads the searched codes, reports them, then sends the found ones to the status refresh once', async () => {
    const check = vi.spyOn(itemsApi, 'check').mockResolvedValue({
      items: [{ item: 'QA1', item_name: 'Pad' } as unknown as CatalogItem],
      not_found: ['QZ9'],
    } as Awaited<ReturnType<typeof itemsApi.check>>);
    const start = vi.spyOn(itemsApi, 'startStatusRefresh').mockResolvedValue({ job_id: 'j1', running: false, done: 1, total: 1, failed: 0 } as Awaited<ReturnType<typeof itemsApi.startStatusRefresh>>);
    const onLoaded = vi.fn();
    const codes = ['QA1', 'QZ9'];
    const { result } = renderHook(() => useQCodeEmsData(codes, onLoaded));

    await waitFor(() => expect(result.current.apiItems.map((i) => i.item_code)).toEqual(['QA1']));
    expect(result.current.apiUnknown).toEqual(['QZ9']);
    expect(check).toHaveBeenCalledWith('t', codes);
    expect(onLoaded).toHaveBeenCalledWith([expect.objectContaining({ item_code: 'QA1' })]);
    await waitFor(() => expect(start).toHaveBeenCalledWith('t', ['QA1']));
    expect(start).toHaveBeenCalledTimes(1);
  });
});
