import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { permissionsFor } from '../../utils/permissions';

const procurement = {
  activeView: 'setup', currentRole: 'ADMIN', setCurrentRole: () => undefined, currentTeam: 'T1', setCurrentTeam: () => undefined,
  currentProcess: '*', setCurrentProcess: () => undefined, currentUser: { employeeId: 'EMP-S001', name: 'Admin' },
  teamsList: [] as { id: string; name: string; active: boolean }[],
  setActiveView: () => undefined, leadWide: false, setLeadWide: () => undefined,
};
const masterData = { processes: [] as { code: string; name: string; active: boolean }[] };
const getToken = () => 'token';
const signOut = () => undefined;
const auth = { session: null as unknown, signOut, getToken, config: null };
const notify = vi.fn();
const setPosition = vi.fn();

vi.mock('../../context/LanguageContext', async () => {
  const { translator } = await import('../../i18n/translate');
  const t = translator('en');
  return { useLanguage: () => ({ language: 'en', t, toggleLanguage: () => undefined }) };
});
vi.mock('../../context/ProcurementContext', () => ({ useProcurement: () => procurement }));
vi.mock('../../context/ReplenishmentContext', () => ({ useReplenishment: () => ({ cart: [] }) }));
vi.mock('../../context/MasterDataContext', () => ({ useMasterData: () => masterData }));
vi.mock('../../context/ThemeContext', () => ({ useTheme: () => ({ theme: 'light', toggleTheme: () => undefined }) }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../../hooks/usePermissions', () => ({ usePermissions: () => permissionsFor('ADMIN') }));
vi.mock('../common/Toast', () => ({ useToast: () => notify }));
vi.mock('../../services/procurementApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/procurementApi')>()),
  usersApi: { setPosition: (...args: unknown[]) => setPosition(...args) },
}));
vi.mock('./OverdueAlerts', () => ({ OverdueAlerts: () => null }));

import { Header } from './Header';

describe('Header', () => {
  afterEach(() => {
    cleanup();
    procurement.currentRole = 'ADMIN';
    procurement.currentProcess = '*';
    procurement.teamsList = [];
    masterData.processes = [];
    auth.session = null;
    notify.mockReset();
    setPosition.mockReset();
  });

  it('titles Settings with its one-line subtitle', () => {
    render(<Header />);
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeTruthy();
    expect(screen.getByText('Master data, purchasing and system, one section per tab')).toBeTruthy();
  });

  it('lists only active teams, keeping the current one', () => {
    procurement.teamsList = [
      { id: 'T1', name: 'Team one', active: false },
      { id: 'T2', name: 'Team two', active: true },
      { id: 'T3', name: 'Team three', active: false },
    ];
    render(<Header />);
    const options = Array.from(screen.getByRole('combobox', { name: 'Team' }).querySelectorAll('option')).map((o) => o.textContent);
    expect(options).toEqual(['Team one', 'Team two']);
  });

  it('tells the engineer when their process cannot be saved to their position', async () => {
    procurement.currentRole = 'REQUESTOR';
    procurement.currentProcess = 'P1';
    masterData.processes = [
      { code: 'P1', name: 'Process one', active: true },
      { code: 'P2', name: 'Process two', active: true },
    ];
    auth.session = { role: 'REQUESTOR', user: { sso_id: 'user-s001', employee_name: 'Engineer' }, expires_at: '2099-01-01T00:00:00Z' };
    setPosition.mockRejectedValueOnce(new Error('offline'));
    render(<Header />);
    fireEvent.change(screen.getByRole('combobox', { name: 'Process' }), { target: { value: 'P2' } });
    await waitFor(() => expect(notify).toHaveBeenCalledWith('Your process could not be saved to your position: offline', { tone: 'warning' }));
  });
});
