import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { permissionsFor } from '../../../utils/permissions';
import { ToastProvider } from '../../common/Toast';
import { sampleProcess } from './testData';

const getToken = () => 'token';
const session = { permissions: { 'ebom.edit': 'ALL' }, position: { process: 'P1' } };
const can = { ...permissionsFor('ADMIN'), editEbom: true };
const processes = [{ code: 'P1', name: 'Pressing', active: true }];

vi.mock('../../../context/LanguageContext', async () => {
  const { translator } = await import('../../../i18n/translate');
  const t = translator('en');
  return { useLanguage: () => ({ language: 'en', t }) };
});
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ session, getToken }) }));
vi.mock('../../../hooks/usePermissions', () => ({ usePermissions: () => can }));
vi.mock('../../../context/MasterDataContext', () => ({ useMasterData: () => ({ processes }) }));
vi.mock('../../../context/ProcurementContext', () => ({ useProcurement: () => ({ currentProcess: 'P1' }) }));
vi.mock('../../../services/ebomApi', () => ({
  ebomApi: {
    process: vi.fn(async () => sampleProcess()),
    categories: vi.fn(async () => ({ items: [] })),
    partGroups: vi.fn(async () => ({ items: [] })),
    saveProcess: vi.fn(),
  },
}));

import { RegisterTab } from './RegisterTab';

const sections = { tabs: [{ id: 'register', label: 'Register' }], active: 'register', onChange: () => undefined };
const renderTab = (target = '') => render(
  <ToastProvider><RegisterTab sections={sections} process="P1" target={target} onProcess={() => undefined} /></ToastProvider>,
);

describe('RegisterTab', () => {
  afterEach(() => cleanup());

  it('opens on the codes of the process, then a target from the tree', async () => {
    renderTab();
    expect(await screen.findByText('Codes known to be used in the process, before they are placed on a machine, unit or assembly.')).toBeTruthy();
    expect(screen.getByText('C9')).toBeTruthy();
    expect(screen.getByText('2 of 2 machines')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: /Press 1/ })[0]);
    await waitFor(() => expect(screen.getAllByText('MCH0000001').length).toBeGreaterThan(0));
  });

  it('counts a deleted row as an unsaved change', async () => {
    renderTab('MCH0000001U1A1');
    expect(await screen.findByRole('table', { name: 'Registered codes' })).toBeTruthy();
    expect(screen.getByText('Press 1 › Feeder › Roller', { selector: 'span' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete C1' }));
    expect(screen.getByRole('button', { name: /Save/ }).hasAttribute('disabled')).toBe(false);
  });

  it('lists similar groups by code', async () => {
    renderTab();
    await screen.findByText('C9');
    fireEvent.click(screen.getByRole('tab', { name: 'By code' }));
    expect(screen.getByText('One code on many targets')).toBeTruthy();
    expect(screen.getByText('Press 1 › Feeder › Roller')).toBeTruthy();
  });
});
