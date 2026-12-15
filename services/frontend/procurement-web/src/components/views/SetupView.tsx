import React, { Suspense } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { CloudDownload, Contact, Cpu, Network, ScrollText, Target, UserCog, Users, Workflow } from 'lucide-react';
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
import { PolicyPage } from '../setup/policy/PolicyPage';
import { SectionPage } from '../setup/SectionPage';

const SgTargetsTab = React.lazy(() => import('./settings/SgTargetsTab').then((m) => ({ default: m.SgTargetsTab })));
const UsersRolesTab = React.lazy(() => import('./settings/UsersRolesTab').then((m) => ({ default: m.UsersRolesTab })));

const SECTION_ICONS: Record<SetupSection, React.ReactNode> = {
  organisation: <Network className="w-4 h-4" />,
  people: <Users className="w-4 h-4" />,
  equipment: <Cpu className="w-4 h-4" />,
  processes: <Workflow className="w-4 h-4" />,
  contacts: <Contact className="w-4 h-4" />,
  'sg-targets': <Target className="w-4 h-4" />,
  policy: <ScrollText className="w-4 h-4" />,
  users: <UserCog className="w-4 h-4" />,
  'ems-sync': <CloudDownload className="w-4 h-4" />,
};

const SECTION_LABEL_KEYS: Record<SetupSection, string> = {
  organisation: 'setup.org.tab',
  people: 'setup.people.tab',
  equipment: 'setup.equipment.tab',
  processes: 'setup.processes.tab',
  contacts: 'sourcing.setup.tab',
  'sg-targets': 'settings.tabSg',
  policy: 'setup.policy.tab',
  users: 'users.title',
  'ems-sync': 'emsSync.tab',
};

/** Groups of the tab line, split by a divider: master data, purchasing, system. */
const SECTION_GROUP: Record<SetupSection, number> = {
  organisation: 0, processes: 0, equipment: 0, people: 0,
  contacts: 1, 'sg-targets': 1, policy: 1,
  users: 2, 'ems-sync': 2,
};

/** The sections this user may open: the system ones are hidden from the others (the server refuses them too). */
function useVisibleSections(): SetupSection[] {
  const can = usePermissions();
  const hidden: Partial<Record<SetupSection, boolean>> = {
    users: !can.grantRoles && !can.editPersonnel,
    'ems-sync': !can.syncEmsPo,
  };
  return SETUP_SECTIONS.filter((id) => !hidden[id]);
}

/**
 * The new Settings at /setup/:section. The old Settings stays at /settings until it is removed.
 * Each page shows the section tabs on its own toolbar: one tab line.
 */
export const SetupView: React.FC = () => {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const visible = useVisibleSections();
  const section = setupSectionFromSlug(useParams<{ section?: string }>().section);
  if (!section || !visible.includes(section)) return <Navigate to={setupPath('organisation')} replace />;

  const sections: SectionTabs = {
    tabs: visible.map((id, i) => ({
      id,
      label: t(SECTION_LABEL_KEYS[id]),
      icon: SECTION_ICONS[id],
      groupStart: i > 0 && SECTION_GROUP[id] !== SECTION_GROUP[visible[i - 1]],
    })),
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
      {section === 'policy' && <PolicyPage sections={sections} />}
      {section === 'ems-sync' && <EmsSyncPage sections={sections} />}
      {(section === 'sg-targets' || section === 'users') && (
        <SectionPage sections={sections}>
          <Suspense fallback={<p className="py-12 text-center text-slate-500 dark:text-slate-400">{t('common.loading')}</p>}>
            {section === 'sg-targets' ? <SgTargetsTab /> : <UsersRolesTab />}
          </Suspense>
        </SectionPage>
      )}
    </div>
  );
};
