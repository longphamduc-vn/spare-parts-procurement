import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { translator } from '../../../i18n/translate';
import { Pager } from './QCodeTable';

let t = translator('vi');
vi.mock('../../../context/LanguageContext', () => ({ useLanguage: () => ({ t, language: 'vi' }) }));

describe('Pager', () => {
  afterEach(() => {
    cleanup();
    t = translator('vi');
  });

  it('pages in the user language', () => {
    const onPage = vi.fn();
    render(<Pager page={0} pageCount={3} pageSize={50} total={120} onPage={onPage} onPageSize={vi.fn()} />);
    const nav = screen.getByRole('navigation', { name: 'Trang' });
    expect(within(nav).getByText('Dòng 1–50 / 120')).toBeTruthy();
    expect(within(nav).getByLabelText('Số dòng mỗi trang')).toBeTruthy();
    fireEvent.click(within(nav).getByRole('button', { name: 'Trang sau' }));
    expect(onPage).toHaveBeenCalledWith(1);
  });
});
