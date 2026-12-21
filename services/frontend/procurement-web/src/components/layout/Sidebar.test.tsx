import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { permissionsFor, type Permissions } from '../../utils/permissions';

let can: Permissions = permissionsFor('ADMIN');
const procurement = {
  activeView: 'setup', setActiveView: () => undefined, isSidebarCollapsed: false, setIsSidebarCollapsed: () => undefined,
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
let session: object | null = null;
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ session }) }));

import { Sidebar } from './Sidebar';

const renderSidebar = () => render(<MemoryRouter><Sidebar /></MemoryRouter>);

describe('Sidebar', () => {
  afterEach(() => cleanup());

  it('shows Operations to super admins only', () => {
    renderSidebar();
    expect(screen.queryByRole('button', { name: 'Operations' })).toBeNull();
    cleanup();
    can = permissionsFor('ADMIN', { 'ops.read': 'ALL', 'users.role.grant': 'ALL' });
    renderSidebar();
    expect(screen.getByRole('button', { name: 'Operations' })).toBeTruthy();
  });

  it('shows one Settings entry, to those who keep master data, people or policy', () => {
    can = permissionsFor('VIEWER');
    renderSidebar();
    expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull();
    cleanup();
    can = permissionsFor('ADMIN');
    renderSidebar();
    expect(screen.getAllByRole('button', { name: /^Settings/ }).map((b) => b.textContent)).toEqual(['Settings']);
  });

  it('shows EBOM to signed-in users, whatever their role', () => {
    can = permissionsFor('VIEWER');
    renderSidebar();
    expect(screen.queryByRole('button', { name: 'EBOM' })).toBeNull();
    cleanup();
    session = { role: 'VIEWER' };
    renderSidebar();
    expect(screen.getByRole('button', { name: 'EBOM' })).toBeTruthy();
    session = null;
  });
});
