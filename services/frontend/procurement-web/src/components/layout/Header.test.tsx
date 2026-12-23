import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { permissionsFor } from '../../utils/permissions';

const procurement = {
  activeView: 'setup', currentRole: 'ADMIN', setCurrentRole: () => undefined, currentTeam: 'T1', setCurrentTeam: () => undefined,
  currentProcess: '*', setCurrentProcess: () => undefined, currentUser: { employeeId: 'EMP-S001', name: 'Admin' },
  teamsList: [] as { id: string; name: string; active: boolean }[],
  setActiveView: () => undefined, leadWide: false, setLeadWide: () => undefined,
  personnelList: [] as { employeeId: string; name: string }[], actingAs: null, actAsRequestor: () => undefined,
};
const masterData = { processes: [] as { code: string; name: string; active: boolean }[] };
const getToken = () => 'token';
const signOut = () => undefined;
const auth = { session: null as unknown, signOut, getToken, config: null };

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
vi.mock('./OverdueAlerts', () => ({ OverdueAlerts: () => null }));

import { Header } from './Header';

afterEach(() => {
  cleanup();
  procurement.currentRole = 'ADMIN';
  procurement.currentProcess = '*';
  procurement.teamsList = [];
  masterData.processes = [];
  auth.session = null;
});

describe('Header', () => {
  it('titles Settings with its one-line subtitle', () => {
    render(<Header />);
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeTruthy();
    expect(screen.getByText('Master data, purchasing and system, one section per tab')).toBeTruthy();
  });
});

describe('Header process and team', () => {
  it('lets an admin pick among active teams and all teams, keeping the current one', () => {
    procurement.teamsList = [
      { id: 'T1', name: 'Team one', active: false },
      { id: 'T2', name: 'Team two', active: true },
      { id: 'T3', name: 'Team three', active: false },
    ];
    render(<Header />);
    const options = Array.from(screen.getByRole('combobox', { name: 'Team' }).querySelectorAll('option')).map((o) => o.textContent);
    expect(options).toEqual(['All teams', 'Team one', 'Team two']);
    expect(screen.getByRole('combobox', { name: 'Process' })).toBeTruthy();
  });

  it('shows a signed-in engineer their own process and team, with nothing to pick', () => {
    procurement.currentRole = 'REQUESTOR';
    procurement.currentProcess = 'P2';
    procurement.teamsList = [{ id: 'T1', name: 'Team one', active: true }];
    masterData.processes = [
      { code: 'P1', name: 'Process one', active: true },
      { code: 'P2', name: 'Process two', active: true },
    ];
    auth.session = {
      role: 'REQUESTOR', position: { process: 'P2', team_id: 'T1' },
      user: { sso_id: 'user-s001', employee_name: 'Engineer' }, expires_at: '2099-01-01T00:00:00Z',
    };
    render(<Header />);
    expect(screen.queryByRole('combobox', { name: 'Process' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Team' })).toBeNull();
    expect(screen.getByTestId('header-process').textContent).toContain('P2');
    expect(screen.getByTestId('header-team').textContent).toBe('Team one');
  });

  it('locks the process and team while an admin views the app as LEC, keeping the role switch', () => {
    procurement.currentRole = 'LEC';
    procurement.currentProcess = 'ANY';
    procurement.teamsList = [{ id: 'T1', name: 'Team one', active: true }];
    auth.session = {
      role: 'ADMIN', position: { team_id: 'T1' },
      user: { sso_id: 'admin-s001', employee_name: 'Admin' }, expires_at: '2099-01-01T00:00:00Z',
    };
    render(<Header />);
    expect(screen.queryByRole('combobox', { name: 'Process' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Team' })).toBeNull();
    expect(screen.getByRole('combobox', { name: 'View as' })).toBeTruthy();
    expect(screen.getByTestId('header-process').textContent).toBe('All processes');
  });
});
