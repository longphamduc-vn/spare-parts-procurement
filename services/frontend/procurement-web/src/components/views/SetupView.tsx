import React, { Suspense } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { CloudDownload, Contact, CornerDownRight, Cpu, Network, ScrollText, Target, UserCog, Users, Workflow } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { usePermissions } from '../../hooks/usePermissions';
import { SETUP_SECTIONS, setupPath, setupSectionFromSlug, type SetupSection } from '../../routes/config';
import type { SectionTabs } from '../setup/sectionTabs';
import { FilterChips } from '../common/FilterChips';
import { OrganisationPage } from '../setup/organisation/OrganisationPage';
import { PeoplePage } from '../setup/people/PeoplePage';
import { EquipmentPage } from '../setup/equipment/EquipmentPage';
import { ProcessesPage } from '../setup/processes/ProcessesPage';
import { ContactsPage } from '../setup/contacts/ContactsPage';
import { EmsSyncPage } from '../setup/emsSync/EmsSyncPage';
import { PolicyPage } from '../setup/policy/PolicyPage';
import { SectionPage } from '../setup/SectionPage';

const SgTargetsTab = React.lazy(() => import('../setup/sgTargets/SgTargetsTab').then((m) => ({ default: m.SgTargetsTab })));
const UsersRolesTab = React.lazy(() => import('../setup/users/UsersRolesTab').then((m) => ({ default: m.UsersRolesTab })));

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

const SETUP_GROUPS = ['master', 'purchasing', 'system'] as const;
type SetupGroup = (typeof SETUP_GROUPS)[number];

/** The group chip a section sits under; the tab line shows the sections of one group. */
const SECTION_GROUP: Record<SetupSection, SetupGroup> = {
  organisation: 'master', processes: 'master', equipment: 'master', people: 'master',
  contacts: 'purchasing', 'sg-targets': 'purchasing', policy: 'purchasing',
  users: 'system', 'ems-sync': 'system',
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

const LEAD_ARROW = <CornerDownRight aria-hidden="true" className="w-3.5 h-3.5 ml-1 self-center shrink-0 text-slate-400" />;

/** The group chips over the page: a chip opens the first section of its group. */
const GroupChips: React.FC<{ visible: SetupSection[]; active: SetupGroup; onOpen: (section: SetupSection) => void }> = ({ visible, active, onOpen }) => {
  const { t } = useLanguage();
  const inGroup = (group: SetupGroup) => visible.filter((id) => SECTION_GROUP[id] === group);
  const chips = SETUP_GROUPS.filter((group) => inGroup(group).length > 0).map((group) => ({ id: group, label: t(`setup.groups.${group}`), count: inGroup(group).length }));
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <FilterChips<SetupGroup> chips={chips} active={active} onChange={(group) => onOpen(inGroup(group)[0])} ariaLabel={t('setup.groups.label')} />
    </div>
  );
};

/**
 * The new Settings at /setup/:section. The old Settings stays at /settings until it is removed.
 * Group chips on top; each page shows its group's sections, led by an arrow, on its own toolbar.
 */
export const SetupView: React.FC = () => {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const visible = useVisibleSections();
  const section = setupSectionFromSlug(useParams<{ section?: string }>().section);
  if (!section || !visible.includes(section)) return <Navigate to={setupPath('organisation')} replace />;

  const group = SECTION_GROUP[section];
  const sections: SectionTabs = {
    tabs: visible
      .filter((id) => SECTION_GROUP[id] === group)
      .map((id, i) => ({ id, label: t(SECTION_LABEL_KEYS[id]), icon: SECTION_ICONS[id], before: i === 0 ? LEAD_ARROW : undefined })),
    active: section,
    onChange: (id) => {
      const next = setupSectionFromSlug(id);
      if (next) navigate(setupPath(next));
    },
    ariaLabel: t('setup.sections'),
  };
  return (
    <div className="animate-fadeIn space-y-2">
      <GroupChips visible={visible} active={group} onOpen={(next) => navigate(setupPath(next))} />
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
