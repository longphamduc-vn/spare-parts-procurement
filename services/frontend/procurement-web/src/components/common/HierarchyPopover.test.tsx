import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { HierarchyToolbar, useLevelOptions } from './HierarchyPopover';

vi.mock('../../context/LanguageContext', async () => {
  const { translator } = await import('../../i18n/translate');
  const t = translator('vi');
  return { useLanguage: () => ({ t, language: 'vi' }) };
});

const LEVELS = ['team', 'process'] as const;

const Toolbar = () => {
  const levels = useLevelOptions(LEVELS, ['process']);
  return (
    <HierarchyToolbar levels={levels} config={{ order: [...LEVELS], enabled: [...LEVELS] }} onChange={() => {}} onReset={() => {}} view="tree" onViewChange={() => {}} hideSwitch />
  );
};

describe('HierarchyToolbar', () => {
  it('names the popover, its levels and its actions in the user language', () => {
    render(<Toolbar />);
    fireEvent.click(screen.getByRole('button', { name: /Phân cấp/ }));
    expect(screen.getByRole('dialog', { name: 'Tùy chỉnh phân cấp' })).toBeTruthy();
    expect(screen.getByText('Phân cấp cây')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Công đoạn' })).toBeTruthy();
    expect(screen.getByText('(đang lọc)')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Đưa Team xuống' })).toBeTruthy();
  });
});
