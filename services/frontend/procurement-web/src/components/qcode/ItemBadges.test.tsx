import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { translator } from '../../i18n/translate';
import type { NexacroItemInfo } from '../../data/nexacroItems';
import type { ReplenishmentRule } from '../../types/replenishment';
import type { RequisitionItem } from '../../types/requisition';
import { InterlockBadges, StatusBadges, describeRule } from './ItemBadges';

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

describe('StatusBadges and describeRule', () => {
  const rule = { id: 'r1', itemCode: 'QC-S0001', team: 'T1', minStock: 2, targetStock: 5, periodic: { intervalDays: 30 }, paused: true } as unknown as ReplenishmentRule;
  afterEach(() => {
    cleanup();
    t = translator('en');
  });

  it('describes a rule in the user language', () => {
    expect(describeRule(rule, translator('en'))).toBe('Min 2→5 · Every 30d');
    expect(describeRule(rule, translator('vi'))).toBe('Tối thiểu 2→5 · Mỗi 30 ngày');
  });

  it('labels the chips with translated statuses, processes and paused rules', () => {
    t = translator('vi');
    const req = { code: 'REQ-2026-0001', status: 'SUBMITTED' } as RequisitionItem;
    render(<StatusBadges openReqs={[req]} rules={[rule]} onSelect={() => undefined} teamName={() => 'Nhóm 1'} />);
    expect(screen.getByRole('button', { name: `Xem yêu cầu mua đang mở: REQ-2026-0001 (${t('status.SUBMITTED')})` })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Xem quy tắc: Nhóm 1 · Mọi công đoạn · Tối thiểu 2→5 · Mỗi 30 ngày (tạm dừng)' })).toBeTruthy();
  });
});
