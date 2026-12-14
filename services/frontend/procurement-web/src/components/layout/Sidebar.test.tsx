import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { permissionsFor, type Permissions } from '../../utils/permissions';

let can: Permissions = permissionsFor('ADMIN');
const procurement = {
  activeView: 'settings', setActiveView: () => undefined, isSidebarCollapsed: false, setIsSidebarCollapsed: () => undefined,
  currentRole: 'ADMIN', currentUser: { employeeId: 'EMP-S001' }, requisitions: [],
};

vi.mock('../../context/LanguageContext', async () => {
  const { translator } = await import('../../i18n/translate');
  const t = translator('en');
  return { useLanguage: () => ({ language: 'en', t }) };
});
vi.mock('../../context/ProcurementContext', () => ({ useProcurement: () => procurement }));
vi.mock('../../context/ReplenishmentContext', () => ({ useReplenishment: () => ({ actionableCount: 0, cart: [] }) }));
vi.mock('../../hooks/usePermissions', () => ({ usePermissions: () => can }));

import { Sidebar } from './Sidebar';

describe('Sidebar', () => {
  afterEach(() => cleanup());

  it('shows Operations to super admins only', () => {
    render(<Sidebar />);
    expect(screen.queryByRole('button', { name: 'Operations' })).toBeNull();
    cleanup();
    can = permissionsFor('ADMIN', { 'ops.read': 'ALL', 'users.role.grant': 'ALL' });
    render(<Sidebar />);
    expect(screen.getByRole('button', { name: 'Operations' })).toBeTruthy();
  });
});
