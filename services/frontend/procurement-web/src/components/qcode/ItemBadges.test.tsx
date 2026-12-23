import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { translator } from '../../i18n/translate';
import type { NexacroItemInfo } from '../../data/nexacroItems';
import { InterlockBadges } from './ItemBadges';

let t = translator('en');
vi.mock('../../context/LanguageContext', () => ({ useLanguage: () => ({ t, language: 'en' }) }));

const item = (o: Partial<NexacroItemInfo>) =>
  ({ item_code: 'QC-S0001', unit_price_status_code: 'UP001', unit_price_sp: 1, ...o }) as NexacroItemInfo;

describe('InterlockBadges', () => {
  afterEach(() => {
    cleanup();
    t = translator('en');
  });

  it('names the interlocks in the user language, with their numbers', () => {
    t = translator('vi');
    render(<InterlockBadges item={item({ interlock_disuse: true, interlock_aging: true, aging_days: 400 })} />);
    expect(screen.getByText('Khoá thủ công')).toBeTruthy();
    expect(screen.getByText('Tồn lâu 400 ngày')).toBeTruthy();
  });

  it('says when nothing blocks, and opens the clicked interlock', () => {
    const onSelect = vi.fn();
    render(<InterlockBadges item={item({ interlock_stop_po: true, interlock_ci_flag: true })} max={1} onSelect={onSelect} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show Stop PO details' }));
    expect(onSelect).toHaveBeenCalledWith({ tab: 'interlocks', anchor: 'stop' });
    expect(screen.getByRole('button', { name: 'Show all 2 interlocks: Stop PO, CI part' })).toBeTruthy();
    cleanup();
    render(<InterlockBadges item={item({})} />);
    expect(screen.getByText('Cleared')).toBeTruthy();
  });
});
