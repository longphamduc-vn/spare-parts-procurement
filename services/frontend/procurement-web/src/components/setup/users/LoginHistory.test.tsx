import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { translator } from '../../../i18n/translate';
import { ApiError, type LoginEvent } from '../../../services/procurementApi';
import { LoginHistory } from './LoginHistory';

const getToken = () => 'tok';
const loginHistory = vi.fn();

vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ getToken }) }));
vi.mock('../../../context/LanguageContext', () => ({ useLanguage: () => ({ t: translator('en') }) }));
vi.mock('../../../services/procurementApi', async (orig) => {
  const actual = await orig<typeof import('../../../services/procurementApi')>();
  return { ...actual, usersApi: { ...actual.usersApi, loginHistory: (...args: unknown[]) => loginHistory(...args) } };
});

const event = (over: Partial<LoginEvent>): LoginEvent => ({
  at: '2026-12-17T02:05:00Z',
  event: 'login',
  method: 'windows',
  sso_id: 'alice01',
  employee_number: 'EMP-S001',
  employee_name: 'Alice Nguyen',
  code: '',
  client_ip: '10.0.0.7',
  user_agent: 'Chrome',
  ...over,
});

const open = () => {
  const details = screen.getByText('Login history').closest('details') as HTMLDetailsElement;
  details.open = true; // jsdom fires the toggle event itself
};

describe('LoginHistory', () => {
  beforeEach(() => loginHistory.mockReset());
  afterEach(cleanup);

  it('loads when opened and shows who, how, the result and the address', async () => {
    loginHistory.mockResolvedValue({
      events: [event({}), event({ event: 'failed', sso_id: 'ghost9', employee_name: '', code: 'WINDOWS_USER_NOT_IN_EMS', client_ip: '10.0.0.8' })],
    });
    render(<LoginHistory />);
    expect(loginHistory).not.toHaveBeenCalled();
    open();

    const table = within(await screen.findByTestId('login-history'));
    expect(loginHistory).toHaveBeenCalledWith('tok', { ssoId: '', event: '' });
    expect(table.getByText('Alice Nguyen')).toBeTruthy();
    expect(table.getByText('ghost9')).toBeTruthy();
    expect(table.getByText('WINDOWS_USER_NOT_IN_EMS')).toBeTruthy();
    expect(table.getByText('Failed')).toBeTruthy();
    expect(table.getByText('10.0.0.8')).toBeTruthy();
  });

  it('filters by result and by login name', async () => {
    loginHistory.mockResolvedValue({ events: [] });
    render(<LoginHistory />);
    open();
    expect(await screen.findByText('No sign-in recorded for this filter.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Result'), { target: { value: 'failed' } });
    await waitFor(() => expect(loginHistory).toHaveBeenLastCalledWith('tok', { ssoId: '', event: 'failed' }));

    const name = screen.getByPlaceholderText('Login name');
    fireEvent.change(name, { target: { value: ' Alice01 ' } });
    fireEvent.keyDown(name, { key: 'Enter' });
    await waitFor(() => expect(loginHistory).toHaveBeenLastCalledWith('tok', { ssoId: 'Alice01', event: 'failed' }));
  });

  it('shows the error of a failed load', async () => {
    loginHistory.mockRejectedValueOnce(new ApiError(403, 'FORBIDDEN', 'not allowed'));
    render(<LoginHistory />);
    open();
    expect((await screen.findByRole('alert')).textContent).toBe('FORBIDDEN: not allowed');
  });
});
