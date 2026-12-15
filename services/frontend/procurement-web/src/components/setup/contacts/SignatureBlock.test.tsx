import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';

vi.mock('../../../context/LanguageContext', async () => {
  const { translator } = await import('../../../i18n/translate');
  return { useLanguage: () => ({ language: 'en', t: translator('en') }) };
});
vi.mock('../../../hooks/usePersistentState', () => ({ usePersistentState: <T,>(_k: string, init: T) => useState(init) }));
vi.mock('../../views/settings/SavedBy', () => ({ SavedBy: () => null }));
vi.mock('../../../context/ProcurementContext', () => ({
  useProcurementData: () => ({
    currentUser: { employeeId: 'E1', name: 'Pat Lee', teamLabel: 'Team 2' },
    personnelList: [{ employeeId: 'E1', name: 'Pat Lee', team: 'Team 2', phone: '0123', email: 'pat@example.corp' }],
  }),
}));

const { SignatureBlock } = await import('./SignatureBlock');

afterEach(cleanup);

describe('SignatureBlock', () => {
  it('takes my part from People, lets me type over it and shows the result', () => {
    render(<SignatureBlock canEdit />);
    const preview = screen.getByTestId('signature-preview');
    expect(preview.innerHTML).toContain('0123');
    expect(preview.innerHTML).toContain('<b><i>Warning</i></b>');
    expect(preview.innerHTML).toContain('The above message and its attachments');
    const phone = screen.getAllByPlaceholderText('0123')[0];
    fireEvent.change(phone, { target: { value: '0999' } });
    fireEvent.change(screen.getByLabelText('Company'), { target: { value: 'Example Co' } });
    expect(preview.innerHTML).toContain('0999');
    expect(preview.innerHTML).toContain('Team 2 |&nbsp;Example Co');
  });

  it('keeps the company part read only without the right to edit', () => {
    render(<SignatureBlock canEdit={false} />);
    expect((screen.getByLabelText('Company') as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText(/^Phone/) as HTMLInputElement).disabled).toBe(false);
  });
});
