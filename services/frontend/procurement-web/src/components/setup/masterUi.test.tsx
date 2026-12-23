import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { StatusPill } from './masterUi';

vi.mock('../../context/LanguageContext', async () => {
  const { translator } = await import('../../i18n/translate');
  return { useLanguage: () => ({ language: 'vi', t: translator('vi') }) };
});

describe('StatusPill', () => {
  afterEach(cleanup);

  it('names the state of a master row in the user language, deleted first', () => {
    render(
      <>
        <StatusPill active deleted={false} />
        <StatusPill active={false} deleted={false} />
        <StatusPill active deleted />
      </>,
    );
    expect(screen.getByText('Hoạt động')).toBeTruthy();
    expect(screen.getByText('Ngừng hoạt động')).toBeTruthy();
    expect(screen.getByText('Đã xoá')).toBeTruthy();
  });
});
