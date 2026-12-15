import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { SectionTabs } from '../setup/sectionTabs';

vi.mock('../../context/LanguageContext', async () => {
  const { translator } = await import('../../i18n/translate');
  const t = translator('en');
  return { useLanguage: () => ({ language: 'en', t }) };
});
// The pages have their own tests: here they show only the section tabs they are given.
const SectionLine = ({ name, sections }: { name: string; sections?: SectionTabs }) => (
  <div>
    <h3>{name}</h3>
    <nav aria-label={sections?.ariaLabel}>
      {sections?.tabs.map((tab) => (
        <button key={tab.id} type="button" aria-pressed={tab.id === sections.active} onClick={() => sections.onChange(tab.id)}>
          {tab.label}
        </button>
      ))}
    </nav>
  </div>
);
vi.mock('../setup/organisation/OrganisationPage', () => ({
  OrganisationPage: (p: { sections?: SectionTabs }) => <SectionLine name="organisation page" sections={p.sections} />,
}));
vi.mock('../setup/people/PeoplePage', () => ({
  PeoplePage: (p: { sections?: SectionTabs }) => <SectionLine name="people page" sections={p.sections} />,
}));
vi.mock('../setup/equipment/EquipmentPage', () => ({
  EquipmentPage: (p: { sections?: SectionTabs }) => <SectionLine name="equipment page" sections={p.sections} />,
}));

import { SetupView } from './SetupView';

const Where = () => <span data-testid="path">{useLocation().pathname}</span>;
const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/setup/:section" element={<SetupView />} />
      </Routes>
      <Where />
    </MemoryRouter>,
  );

describe('SetupView', () => {
  afterEach(() => cleanup());

  it('renders each section with the section tabs on one line', () => {
    renderAt('/setup/organisation');
    expect(screen.getByText('organisation page')).toBeTruthy();
    const tabs = screen.getByRole('navigation', { name: 'Settings sections' });
    expect(tabs.textContent).toBe('OrganisationPeopleLines & EM NoProcessesContacts');
    expect(screen.getByRole('button', { name: 'Organisation' }).getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'People' }));
    expect(screen.getByText('people page')).toBeTruthy();
    expect(screen.getByTestId('path').textContent).toBe('/setup/people');
    expect(screen.getByRole('button', { name: 'People' }).getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Lines & EM No' }));
    expect(screen.getByText('equipment page')).toBeTruthy();
    expect(screen.getByTestId('path').textContent).toBe('/setup/equipment');
  });

  it('opens a section by its URL', () => {
    renderAt('/setup/People');
    expect(screen.getByText('people page')).toBeTruthy();
  });

  it('sends an unknown section to Organisation', () => {
    renderAt('/setup/nothing');
    expect(screen.getByText('organisation page')).toBeTruthy();
    expect(screen.getByTestId('path').textContent).toBe('/setup/organisation');
  });
});
