import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const perms = vi.hoisted(() => ({ readRequisitions: false, readEmsPo: true }));

vi.mock('../../context/LanguageContext', async () => {
  const { translator } = await import('../../i18n/translate');
  return { useLanguage: () => ({ language: 'en', t: translator('en'), toggleLanguage: () => undefined }) };
});
vi.mock('../../hooks/usePermissions', () => ({ usePermissions: () => perms }));
vi.mock('../poTracking/PoLinesTab', () => ({
  PoLinesTab: ({ sections }: { sections: { tabs: { label: string }[] } }) => <p>PO lines tab: {sections.tabs.map((d) => d.label).join(', ')}</p>,
}));

import { ProgressView } from './ProgressView';

const renderAt = (path: string) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/progress" element={<ProgressView />} />
      <Route path="/progress/:tab" element={<ProgressView />} />
      <Route path="/" element={<p>Start page</p>} />
    </Routes>
  </MemoryRouter>,
);

describe('ProgressView tabs', () => {
  afterEach(() => {
    cleanup();
    perms.readRequisitions = false;
    perms.readEmsPo = true;
  });

  it('opens the first tab the role has: only the EMS PO lines without requisition rights', () => {
    renderAt('/progress');
    expect(screen.getByText('PO lines tab: EMS PO lines')).toBeTruthy();
  });

  it('sends an unknown tab to the first one', () => {
    renderAt('/progress/nothing');
    expect(screen.getByText('PO lines tab: EMS PO lines')).toBeTruthy();
  });

  it('sends a role with neither right back to the start page', () => {
    perms.readEmsPo = false;
    renderAt('/progress/po-lines');
    expect(screen.getByText('Start page')).toBeTruthy();
  });
});
