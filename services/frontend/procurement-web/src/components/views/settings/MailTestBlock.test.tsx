import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

vi.mock('../../../data/dataMode', async (orig) => ({ ...(await orig<typeof import('../../../data/dataMode')>()), isSsoDataMode: () => true }));
vi.mock('../../../context/LanguageContext', async () => {
  const { translator } = await import('../../../i18n/translate');
  return { useLanguage: () => ({ language: 'en', t: translator('en') }) };
});
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ getToken: () => 't', session: null }) }));
vi.mock('../../../hooks/usePersistentState', async () => {
  const React = await import('react');
  return { usePersistentState: (_k: string, init: string) => React.useState(init) };
});

import { MailTestBlock } from './MailTestBlock';
import { mailApi } from '../../../services/mailApi';

describe('MailTestBlock', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('sends a test mail to the address given and says so', async () => {
    const send = vi.spyOn(mailApi, 'send').mockResolvedValue({ sent: true, to: ['me@example.corp'], cc: [] });
    render(<MailTestBlock />);
    const button = screen.getByRole('button', { name: 'Send test mail' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Test mail recipient'), { target: { value: 'me@example.corp' } });
    fireEvent.click(button);
    expect(await screen.findByRole('status')).toHaveProperty('textContent', 'Sent to me@example.corp: check the mailbox.');
    expect(send.mock.calls[0][1]).toMatchObject({ to: [{ email: 'me@example.corp' }], subject: '[Procurement] Test mail' });
  });

  it('shows what the webmail answered when the mail is not sent', async () => {
    vi.spyOn(mailApi, 'send').mockRejectedValue(new Error('MAIL_BASE_URL, MAIL_SEND_PATH and MAIL_LOGIN_PATH must be set'));
    render(<MailTestBlock />);
    fireEvent.change(screen.getByLabelText('Test mail recipient'), { target: { value: 'me@example.corp' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send test mail' }));
    expect((await screen.findByRole('alert')).textContent).toContain('must be set');
  });
});
