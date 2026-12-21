import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { SectionTabs } from '../setup/sectionTabs';
import { permissionsFor } from '../../utils/permissions';
import type { UserRole } from '../../types/navigation';

const who = vi.hoisted(() => ({ role: 'LEC' as UserRole }));
vi.mock('../../hooks/usePermissions', () => ({ usePermissions: () => permissionsFor(who.role) }));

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
vi.mock('../setup/processes/ProcessesPage', () => ({
  ProcessesPage: (p: { sections?: SectionTabs }) => <SectionLine name="processes page" sections={p.sections} />,
}));
vi.mock('../setup/equipment/EquipmentPage', () => ({
  EquipmentPage: (p: { sections?: SectionTabs }) => <SectionLine name="equipment page" sections={p.sections} />,
}));
vi.mock('../setup/models/ModelsPage', () => ({
  ModelsPage: (p: { sections?: SectionTabs }) => <SectionLine name="models page" sections={p.sections} />,
}));
vi.mock('../setup/contacts/ContactsPage', () => ({
  ContactsPage: (p: { sections?: SectionTabs }) => <SectionLine name="contacts page" sections={p.sections} />,
}));
vi.mock('../setup/emsSync/EmsSyncPage', () => ({
  EmsSyncPage: (p: { sections?: SectionTabs }) => <SectionLine name="ems sync page" sections={p.sections} />,
}));
vi.mock('../setup/policy/PolicyPage', () => ({
  PolicyPage: (p: { sections?: SectionTabs }) => <SectionLine name="policy page" sections={p.sections} />,
}));
vi.mock('../setup/SectionPage', () => ({
  SectionPage: (p: { sections: SectionTabs; children: React.ReactNode }) => (
    <>
      <SectionLine name="section page" sections={p.sections} />
      {p.children}
    </>
  ),
}));
vi.mock('../setup/sgTargets/SgTargetsTab', () => ({ SgTargetsTab: () => <div>sg targets body</div> }));
vi.mock('../setup/users/UsersRolesTab', () => ({ UsersRolesTab: () => <div>users body</div> }));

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
  afterEach(() => {
    cleanup();
    who.role = 'LEC';
  });

  it('renders each section with the tabs of its group on the toolbar', () => {
    renderAt('/setup/organisation');
    expect(screen.getByText('organisation page')).toBeTruthy();
    const tabs = screen.getByRole('navigation', { name: 'Settings sections' });
    expect(tabs.textContent).toBe('OrganisationPeopleProcesses');
    expect(screen.getByRole('button', { name: 'Organisation' }).getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'People' }));
    expect(screen.getByText('people page')).toBeTruthy();
    expect(screen.getByTestId('path').textContent).toBe('/setup/people');
    expect(screen.getByRole('button', { name: 'People' }).getAttribute('aria-pressed')).toBe('true');

    // EM No and Models open from the Sidebar's Equipment group: their own page, no settings tabs.
    cleanup();
    renderAt('/setup/equipment');
    expect(screen.getByText('equipment page')).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Settings sections' })).toBeNull();
  });

  it('opens a section by its URL', () => {
    renderAt('/setup/People');
    expect(screen.getByText('people page')).toBeTruthy();
  });

  it('shows EMS sync to ADMIN only', () => {
    renderAt('/setup/ems-sync');
    expect(screen.getByTestId('path').textContent).toBe('/setup/organisation');
    cleanup();
    who.role = 'ADMIN';
    renderAt('/setup/ems-sync');
    expect(screen.getByText('ems sync page')).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Settings sections' }).textContent).toBe('Users & rolesEMS sync');
  });

  it('sends an unknown section to Organisation', () => {
    renderAt('/setup/nothing');
    expect(screen.getByText('organisation page')).toBeTruthy();
    expect(screen.getByTestId('path').textContent).toBe('/setup/organisation');
  });
});

describe('SetupView sections by group and role', () => {
  afterEach(() => {
    cleanup();
    who.role = 'LEC';
  });

  it('groups the sections under chips; a chip opens the first section of its group', () => {
    renderAt('/setup/organisation');
    const chips = screen.getByRole('group', { name: 'Settings groups' });
    expect(Array.from(chips.querySelectorAll('button')).map((b) => b.textContent)).toEqual(['Master data', 'Purchasing', 'System']);

    fireEvent.click(screen.getByRole('button', { name: 'Purchasing' }));
    expect(screen.getByTestId('path').textContent).toBe('/setup/contacts');
    expect(screen.getByRole('navigation', { name: 'Settings sections' }).textContent).toBe('ContactsSG targetsPolicy');
    expect(screen.getByRole('button', { name: 'Purchasing' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('hides a group none of whose sections the user may open', () => {
    who.role = 'REQUESTOR';
    renderAt('/setup/organisation');
    expect(screen.queryByRole('button', { name: /^System/ })).toBeNull();
  });

  it('shows Users & roles to those who grant roles or place people only', async () => {
    who.role = 'REQUESTOR';
    renderAt('/setup/users');
    expect(screen.getByTestId('path').textContent).toBe('/setup/organisation');
    cleanup();
    who.role = 'LEC';
    renderAt('/setup/users');
    expect(await screen.findByText('users body')).toBeTruthy();
  });

  it('opens SG targets and Policy', async () => {
    renderAt('/setup/sg-targets');
    expect(await screen.findByText('sg targets body')).toBeTruthy();
    cleanup();
    renderAt('/setup/policy');
    expect(screen.getByText('policy page')).toBeTruthy();
  });
});
