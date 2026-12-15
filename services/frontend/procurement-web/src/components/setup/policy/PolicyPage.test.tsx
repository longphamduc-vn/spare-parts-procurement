import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { SectionTabs } from '../sectionTabs';

vi.mock('../../../context/LanguageContext', async () => {
  const { translator } = await import('../../../i18n/translate');
  const t = translator('en');
  return { useLanguage: () => ({ language: 'en', t }) };
});
vi.mock('../../../hooks/usePermissions', () => ({ usePermissions: () => ({ editAlerts: false }) }));
vi.mock('../../views/settings/ReasonsSection', () => ({ ReasonsSection: () => <div>reasons body</div> }));
vi.mock('../../views/settings/OverdueAlertsTab', () => ({
  OverdueAlertsTab: (p: { canEdit: boolean }) => <div>alerts body {p.canEdit ? 'editable' : 'read only'}</div>,
}));

import { PolicyPage } from './PolicyPage';

const sections: SectionTabs = { tabs: [{ id: 'policy', label: 'Policy' }], active: 'policy', onChange: () => undefined };
const Where = () => <span data-testid="where">{useLocation().search}</span>;
const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <PolicyPage sections={sections} />
      <Where />
    </MemoryRouter>,
  );

describe('PolicyPage', () => {
  afterEach(cleanup);

  it('shows the purchase reasons first and switches to the overdue alerts', async () => {
    renderAt('/setup/policy');
    expect(await screen.findByText('reasons body')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Overdue alerts' }));
    expect(await screen.findByText('alerts body read only')).toBeTruthy();
    expect(screen.getByTestId('where').textContent).toBe('?part=alerts');
  });

  it('opens the part named in the link', async () => {
    renderAt('/setup/policy?part=alerts');
    expect(await screen.findByText('alerts body read only')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Overdue alerts' }).getAttribute('aria-selected')).toBe('true');
  });
});
