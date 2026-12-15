import React from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { CloudDownload, Contact, Cpu, Network, Users, Workflow } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { usePermissions } from '../../hooks/usePermissions';
import { SETUP_SECTIONS, setupPath, setupSectionFromSlug, type SetupSection } from '../../routes/config';
import type { SectionTabs } from '../setup/sectionTabs';
import { OrganisationPage } from '../setup/organisation/OrganisationPage';
import { PeoplePage } from '../setup/people/PeoplePage';
import { EquipmentPage } from '../setup/equipment/EquipmentPage';
import { ProcessesPage } from '../setup/processes/ProcessesPage';
import { ContactsPage } from '../setup/contacts/ContactsPage';
import { EmsSyncPage } from '../setup/emsSync/EmsSyncPage';

const SECTION_ICONS: Record<SetupSection, React.ReactNode> = {
  organisation: <Network className="w-4 h-4" />,
  people: <Users className="w-4 h-4" />,
  equipment: <Cpu className="w-4 h-4" />,
  processes: <Workflow className="w-4 h-4" />,
  contacts: <Contact className="w-4 h-4" />,
  'ems-sync': <CloudDownload className="w-4 h-4" />,
};

const SECTION_LABEL_KEYS: Record<SetupSection, string> = {
  organisation: 'setup.org.tab',
  people: 'setup.people.tab',
  equipment: 'setup.equipment.tab',
  processes: 'setup.processes.tab',
  contacts: 'sourcing.setup.tab',
  'ems-sync': 'emsSync.tab',
};

/**
 * The new Settings at /setup/:section. The old Settings stays at /settings until every section
 * has moved here. Each page shows the section tabs on its own toolbar: one tab line.
 */
export const SetupView: React.FC = () => {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const canSync = usePermissions().syncEmsPo;
  const section = setupSectionFromSlug(useParams<{ section?: string }>().section);
  // EMS sync is ADMIN's: hidden from the others (the server refuses them too).
  if (!section || (section === 'ems-sync' && !canSync)) return <Navigate to={setupPath('organisation')} replace />;

  const sections: SectionTabs = {
    tabs: SETUP_SECTIONS.filter((id) => id !== 'ems-sync' || canSync).map((id) => ({ id, label: t(SECTION_LABEL_KEYS[id]), icon: SECTION_ICONS[id] })),
    active: section,
    onChange: (id) => {
      const next = setupSectionFromSlug(id);
      if (next) navigate(setupPath(next));
    },
    ariaLabel: t('setup.sections'),
  };
  return (
    <div className="animate-fadeIn">
      {section === 'organisation' && <OrganisationPage sections={sections} />}
      {section === 'people' && <PeoplePage sections={sections} />}
      {section === 'equipment' && <EquipmentPage sections={sections} />}
      {section === 'processes' && <ProcessesPage sections={sections} />}
      {section === 'contacts' && <ContactsPage sections={sections} />}
      {section === 'ems-sync' && <EmsSyncPage sections={sections} />}
    </div>
  );
};
