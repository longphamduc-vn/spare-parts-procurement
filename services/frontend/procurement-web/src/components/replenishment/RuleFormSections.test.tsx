import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { RulePreview } from './RuleFormSections';
import type { ReplenishmentSuggestion } from '../../types/replenishment';

vi.mock('../../context/LanguageContext', async () => {
  const { translator } = await import('../../i18n/translate');
  return { useLanguage: () => ({ language: 'vi', t: translator('vi') }) };
});

const suggestion = (o: Partial<ReplenishmentSuggestion>) =>
  ({ purchaseCode: 'QC-S0001', urgency: 'OVERDUE', openQty: 0, suggestedQty: 4, estimatedCost: 20, blocked: false, transferQty: 0, ...o }) as ReplenishmentSuggestion;

describe('RulePreview', () => {
  afterEach(cleanup);

  it('words the suggestion in the user language', () => {
    render(<RulePreview preview={suggestion({ daysUntilDue: -3, nextDueAt: '2026-12-20T00:00:00Z', blocked: true })} code="QC-S0001" />);
    expect(screen.getByText('Quá hạn')).toBeTruthy();
    expect(screen.getByText(/lần đặt tới 2026-12-20 \(quá hạn 3 ngày\)/)).toBeTruthy();
    expect(screen.getByText('Ngừng PO / Không dùng: mua mới sẽ bị chặn.')).toBeTruthy();
  });

  it('says when there is nothing to suggest', () => {
    render(<RulePreview preview={null} code="QC-S0001" />);
    expect(screen.getByText('Hiện chưa có gợi ý: tồn kho trên mức tối thiểu và chưa đến hạn đặt.')).toBeTruthy();
  });
});
