import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { permissionsFor } from '../../utils/permissions';

const procurement = {
  activeView: 'setup', currentRole: 'ADMIN', setCurrentRole: () => undefined, currentTeam: 'T1', setCurrentTeam: () => undefined,
  currentProcess: '*', setCurrentProcess: () => undefined, currentUser: { employeeId: 'EMP-S001', name: 'Admin' }, teamsList: [],
  setActiveView: () => undefined, leadWide: false, setLeadWide: () => undefined,
};

vi.mock('../../context/LanguageContext', async () => {
  const { translator } = await import('../../i18n/translate');
  const t = translator('en');
  return { useLanguage: () => ({ language: 'en', t, toggleLanguage: () => undefined }) };
});
vi.mock('../../context/ProcurementContext', () => ({ useProcurement: () => procurement }));
vi.mock('../../context/ReplenishmentContext', () => ({ useReplenishment: () => ({ cart: [] }) }));
vi.mock('../../context/MasterDataContext', () => ({ useMasterData: () => ({ processes: [] }) }));
vi.mock('../../context/ThemeContext', () => ({ useTheme: () => ({ theme: 'light', toggleTheme: () => undefined }) }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ session: null, signOut: () => undefined, getToken: () => null, config: null }) }));
vi.mock('../../hooks/usePermissions', () => ({ usePermissions: () => permissionsFor('ADMIN') }));
vi.mock('./OverdueAlerts', () => ({ OverdueAlerts: () => null }));

import { Header } from './Header';

describe('Header', () => {
  afterEach(() => cleanup());

  it('titles the new Settings with its one-line subtitle', () => {
    render(<Header />);
    expect(screen.getByRole('heading', { name: 'Settings (new)' })).toBeTruthy();
    expect(screen.getByText('Master data, people and policy, one section per tab')).toBeTruthy();
  });
});
