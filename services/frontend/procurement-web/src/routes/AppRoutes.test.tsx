import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';

// Only the routing is under test: each view shows its name.
vi.mock('../components/views/SetupView', () => ({ SetupView: () => <div>new settings</div> }));
vi.mock('../context/LanguageContext', async () => {
  const { translator } = await import('../i18n/translate');
  return { useLanguage: () => ({ language: 'en', t: translator('en') }) };
});

import { AppRoutes, migrateLegacyHash } from './AppRoutes';

const Where = () => {
  const { pathname, search } = useLocation();
  return <span data-testid="where">{pathname + search}</span>;
};
const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
      <Where />
    </MemoryRouter>,
  );

describe('old Settings links', () => {
  afterEach(cleanup);

  it('go to the section their tab moved to', async () => {
    renderAt('/settings/alerts');
    expect(await screen.findByText('new settings')).toBeTruthy();
    expect(screen.getByTestId('where').textContent).toBe('/setup/policy?part=alerts');
    cleanup();
    renderAt('/settings');
    expect(await screen.findByText('new settings')).toBeTruthy();
    expect(screen.getByTestId('where').textContent).toBe('/setup/organisation');
  });

  it('send Items, which has no new home, to Organisation', async () => {
    renderAt('/settings/items');
    expect(await screen.findByText('new settings')).toBeTruthy();
    expect(screen.getByTestId('where').textContent).toBe('/setup/organisation');
  });

  it('keep their tab when saved as an old hash link, so the route can redirect them', () => {
    window.history.replaceState(null, '', '/#/settings/users');
    migrateLegacyHash();
    expect(window.location.pathname).toBe('/settings/users');
    window.history.replaceState(null, '', '/');
  });
});
