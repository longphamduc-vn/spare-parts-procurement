import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { OverPurchaseMark, ReclassifyReason } from './ReviewPanelParts';
import type { RequisitionItem } from '../../types/requisition';

vi.mock('../../context/LanguageContext', async () => {
  const { translator } = await import('../../i18n/translate');
  return { useLanguage: () => ({ language: 'en', t: translator('en') }) };
});
vi.mock('../../context/ProcurementContext', () => ({ useProcurement: () => ({ requisitions: [] }) }));

const req = { id: 'r1', reasonGroup: 'Setup' } as unknown as RequisitionItem;

describe('ReviewPanelParts', () => {
  afterEach(cleanup);

  it('ReclassifyReason reuses the spelling of a group in use and skips the current one', () => {
    const onReclassify = vi.fn();
    render(<ReclassifyReason req={req} groups={['Setup', 'Wear']} onReclassify={onReclassify} />);
    const input = screen.getByLabelText('Reason group');
    const button = screen.getByText('Set group') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.change(input, { target: { value: '  wear ' } });
    fireEvent.click(button);
    expect(onReclassify).toHaveBeenCalledWith('Wear', undefined);
  });

  it('OverPurchaseMark marks with the typed reason', () => {
    const onMark = vi.fn();
    render(<OverPurchaseMark req={req} onMark={onMark} />);
    fireEvent.change(screen.getByLabelText('Common over purchase reason'), { target: { value: 'Setup change' } });
    fireEvent.click(screen.getByText('Mark over'));
    expect(onMark).toHaveBeenCalledWith(true, 'Setup change');
  });
});
