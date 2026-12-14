import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { DrawingsBlock } from './DrawingsBlock';
import { itemsApi } from '../../services/itemsApi';

const img = (no: string) => ({ drawing_no: no, sha256: no.padEnd(64, 'a'), width: 800, height: 600, bytes: 1000, url: `/api/v1/drawings/${no}.webp`, thumb_url: `/api/v1/drawings/${no}.webp?size=thumb` });

describe('DrawingsBlock', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('shows the thumbnails of the Q-code, each linking to the full image', async () => {
    const spy = vi.spyOn(itemsApi, 'drawings').mockResolvedValue({ qcode: 'QCAA31103', images: [img('ND00357881'), img('ND00357882')] });
    render(<DrawingsBlock code="QCAA31103" token="t" lang="en" />);
    const thumb = await screen.findByAltText('Drawing ND00357881');
    expect(thumb.getAttribute('src')).toMatch(/\/api\/v1\/drawings\/ND00357881\.webp\?size=thumb$/);
    expect(thumb.closest('a')?.getAttribute('href')).toMatch(/ND00357881\.webp$/);
    expect(screen.getByAltText('Drawing ND00357882')).toBeTruthy();
    expect(spy).toHaveBeenCalledWith('t', 'QCAA31103');
  });

  it('says when FDM has no drawing or answers an error', async () => {
    vi.spyOn(itemsApi, 'drawings').mockResolvedValueOnce({ qcode: 'Q1', images: [] }).mockRejectedValueOnce(new Error('FDM_SEARCH_PATH is not set'));
    const { rerender } = render(<DrawingsBlock code="Q1" token="t" lang="vi" />);
    expect(await screen.findByText('Không có bản vẽ trên FDM.')).toBeTruthy();
    rerender(<DrawingsBlock code="Q2" token="t" lang="vi" />);
    expect(await screen.findByText('FDM_SEARCH_PATH is not set')).toBeTruthy();
  });
});
