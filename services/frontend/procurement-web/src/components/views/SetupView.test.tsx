import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { SectionTabs } from '../setup/sectionTabs';
import { permissionsFor } from '../../utils/permissions';
import type { UserRole } from '../../types/navigation';

const who = vi.hoisted(() => ({ role: 'APPROVER' as UserRole }));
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
        <button key={tab.id} data-group-start={tab.groupStart ? 'yes' : undefined} type="button" aria-pressed={tab.id === sections.active} onClick={() => sections.onChange(tab.id)}>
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
vi.mock('./settings/SgTargetsTab', () => ({ SgTargetsTab: () => <div>sg targets body</div> }));
vi.mock('./settings/UsersRolesTab', () => ({ UsersRolesTab: () => <div>users body</div> }));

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
    who.role = 'APPROVER';
  });

  it('renders each section with the section tabs on one line', () => {
    renderAt('/setup/organisation');
    expect(screen.getByText('organisation page')).toBeTruthy();
    const tabs = screen.getByRole('navigation', { name: 'Settings sections' });
    expect(tabs.textContent).toBe('OrganisationProcessesEM NoPeopleContactsSG targetsPolicyUsers & roles');
    expect(screen.getByRole('button', { name: 'Organisation' }).getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'People' }));
    expect(screen.getByText('people page')).toBeTruthy();
    expect(screen.getByTestId('path').textContent).toBe('/setup/people');
    expect(screen.getByRole('button', { name: 'People' }).getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'EM No' }));
    expect(screen.getByText('equipment page')).toBeTruthy();
    expect(screen.getByTestId('path').textContent).toBe('/setup/equipment');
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
    expect(screen.getByRole('navigation', { name: 'Settings sections' }).textContent).toBe(
      'OrganisationProcessesEM NoPeopleContactsSG targetsPolicyUsers & rolesEMS sync',
    );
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
    who.role = 'APPROVER';
  });

  it('splits the tab line into master data, purchasing and system', () => {
    who.role = 'ADMIN';
    renderAt('/setup/organisation');
    const starts = Array.from(document.querySelectorAll('[data-group-start]')).map((b) => b.textContent);
    expect(starts).toEqual(['Contacts', 'Users & roles']);
  });

  it('shows Users & roles to those who grant roles or place people only', async () => {
    who.role = 'REQUESTOR';
    renderAt('/setup/users');
    expect(screen.getByTestId('path').textContent).toBe('/setup/organisation');
    cleanup();
    who.role = 'APPROVER';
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
