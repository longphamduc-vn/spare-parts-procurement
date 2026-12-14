import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { ItemCard } from './LeaderSessionParts';
import type { AgendaGroup } from '../../utils/leaderReview';

describe('ItemCard', () => {
  afterEach(cleanup);

  it('says when the code is not in the catalog', () => {
    render(<ItemCard g={{ key: 'G1', itemCode: 'QX1' } as AgendaGroup} item={null} stock={null} onPreview={vi.fn()} />);
    expect(screen.getByText('QX1 is not in the catalog: no picture or stock data.')).toBeTruthy();
  });
});
