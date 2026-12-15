import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { mailApi } from '../../../services/mailApi';

vi.mock('../../../context/LanguageContext', async () => {
  const { translator } = await import('../../../i18n/translate');
  return { useLanguage: () => ({ language: 'en', t: translator('en') }) };
});
vi.mock('../../../hooks/usePersistentState', () => ({ usePersistentState: <T,>(_k: string, init: T) => useState(init) }));
vi.mock('../../views/settings/SavedBy', () => ({ SavedBy: () => null }));
vi.mock('../../../data/dataMode', async (orig) => ({ ...(await orig<typeof import('../../../data/dataMode')>()), isSsoDataMode: () => true }));
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ getToken: () => 't' }) }));
vi.mock('../../common/Confirm', () => ({ useConfirm: () => async () => true }));
vi.mock('../../../context/ProcurementContext', () => ({
  useProcurementData: () => ({
    currentUser: { employeeId: 'E1', name: 'Pat Lee', teamLabel: 'Team 2' },
    personnelList: [{ employeeId: 'E1', name: 'Pat Lee', team: 'Team 2', phone: '0123', email: 'pat@example.com' }],
  }),
}));

const { MailSettingsDrawer } = await import('./MailSettingsDrawer');

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('MailSettingsDrawer', () => {
  it('edits one template at a time and previews the whole mail with sample codes and the signature', async () => {
    render(<MailSettingsDrawer canEdit onClose={() => undefined} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Price request mail' }));
    const subject = screen.getByLabelText('Subject') as HTMLInputElement;
    expect(subject.value).toBe('[Request price] {count} code(s) - {team}');
    expect(screen.getByTestId('preview-subject').textContent).toBe('[Request price] 2 code(s) - Sample team');
    const body = screen.getByTestId('preview-body').innerHTML;
    expect(body).toContain('QC-S0001');
    expect(body).toContain('<b>Pat Lee</b>');
    expect(body).toContain('Warning');
    fireEvent.click(screen.getByRole('button', { name: 'Subject {count}' }));
    expect(subject.value.endsWith('{team}{count}')).toBe(true);
    expect(screen.queryByRole('button', { name: '{maker}' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'More placeholders (one-code mails)' }));
    expect(screen.getByRole('button', { name: '{maker}' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '{lec}' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Default/ }));
    await waitFor(() => expect(subject.value).toBe('[Request price] {count} code(s) - {team}'));
  });

  it('sends the chosen template, formatted, to my own address by default', async () => {
    const send = vi.spyOn(mailApi, 'send').mockResolvedValue({ sent: true, to: ['pat@example.com'], cc: [] });
    render(<MailSettingsDrawer canEdit onClose={() => undefined} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Test mail' }));
    expect((screen.getByLabelText('Test mail recipient') as HTMLInputElement).value).toBe('pat@example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Send test mail' }));
    await screen.findByRole('status');
    const mail = send.mock.calls[0][1];
    expect(mail.to).toEqual([{ email: 'pat@example.com' }]);
    expect(mail.subject).toBe('[Test] [Active Code] 2 code(s) - Sample team');
    expect(mail.html).toContain('<b>Pat Lee</b>');
  });
});
