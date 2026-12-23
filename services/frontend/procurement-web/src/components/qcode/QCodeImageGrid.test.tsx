import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { LanguageProvider } from '../../context/LanguageContext';
import type { NexacroItemInfo } from '../../data/nexacroItems';
import { itemsApi } from '../../services/itemsApi';
import { QCodeImageGrid } from './QCodeImageGrid';

const item = (code: string, o: Partial<NexacroItemInfo> = {}) =>
  ({
    item_code: code,
    description: 'Pneumatic Cylinder ** CDQ2, SAMPLE MAKER, Inner Diameter:32mm',
    model: 'CDQ2',
    maker: 'SAMPLE MAKER',
    uom: 'EA',
    unit_price_sp: 12.5,
    unit_price_status_code: 'UP001',
    available_qty: 3,
    lead_time_days: 30,
    ...o,
  }) as NexacroItemInfo;

describe('QCodeImageGrid', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('shows each Q-code as a large picture with its buying facts, and looks up a missing drawing', async () => {
    const thumb = `/api/v1/drawings/${'a'.repeat(64)}.webp?size=thumb`;
    const onThumb = vi.fn();
    const onPreview = vi.fn();
    vi.spyOn(itemsApi, 'drawings').mockResolvedValue({ qcode: 'QB2', images: [
      { drawing_no: 'D9', sha256: 'b'.repeat(64), width: 10, height: 10, bytes: 1, url: '/x.webp', thumb_url: '/x.webp?size=thumb' },
    ] });
    render(
      <LanguageProvider>
        <QCodeImageGrid items={[item('QA1'), item('QB2')]} thumbs={{ QA1: thumb }} customNames={{}} selected={new Set()}
          onToggleSelect={() => undefined} verdictFor={() => ({ verdict: 'OK', reasons: [] })}
          onOpen={() => undefined} onPreview={onPreview} onThumb={onThumb} token="t" />
      </LanguageProvider>,
    );
    expect(screen.getByAltText('Drawing QA1').getAttribute('src')).toMatch(new RegExp(`${thumb.replace(/[.?]/g, '\\$&')}$`)); // the card shows the small copy
    expect(screen.getAllByText('Pneumatic Cylinder')).toHaveLength(2);
    expect(screen.getAllByText('12.50 USD')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Look up FDM' }));
    await vi.waitFor(() => expect(onThumb).toHaveBeenCalledWith('QB2', '/x.webp?size=thumb'));
    fireEvent.click(screen.getByAltText('Drawing QA1'));
    expect(onPreview).toHaveBeenCalledWith(expect.objectContaining({ item_code: 'QA1' }));
  });
});
