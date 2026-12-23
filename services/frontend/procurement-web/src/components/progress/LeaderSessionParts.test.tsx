import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { ItemCard } from './LeaderSessionParts';
import type { AgendaGroup } from '../../utils/leaderReview';

vi.mock('../../context/LanguageContext', async () => {
  const { translator } = await import('../../i18n/translate');
  return { useLanguage: () => ({ language: 'vi', t: translator('vi') }) };
});

describe('ItemCard', () => {
  afterEach(cleanup);

  it('says when the code is not in the catalog, in the user\'s language', () => {
    render(<ItemCard g={{ key: 'G1', itemCode: 'QX1' } as AgendaGroup} item={null} stock={null} onPreview={vi.fn()} />);
    expect(screen.getByText('QX1 không có trong danh mục: không có ảnh hay dữ liệu tồn kho.')).toBeTruthy();
  });
});
