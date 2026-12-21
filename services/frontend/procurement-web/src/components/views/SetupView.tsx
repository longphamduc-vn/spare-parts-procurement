import React, { Suspense } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { Boxes, CloudDownload, Contact, Cpu, Network, ScrollText, Target, UserCog, Users, Workflow } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { usePermissions } from '../../hooks/usePermissions';
import { SETUP_SECTIONS, setupPath, setupSectionFromSlug, type SetupSection } from '../../routes/config';
import type { SectionTabs } from '../setup/sectionTabs';
import { FilterChips } from '../common/FilterChips';
import { OrganisationPage } from '../setup/organisation/OrganisationPage';
import { PeoplePage } from '../setup/people/PeoplePage';
import { ProcessesPage } from '../setup/processes/ProcessesPage';
import { EquipmentPage } from '../setup/equipment/EquipmentPage';
import { ContactsPage } from '../setup/contacts/ContactsPage';
import { ModelsPage } from '../setup/models/ModelsPage';
import { EmsSyncPage } from '../setup/emsSync/EmsSyncPage';
import { PolicyPage } from '../setup/policy/PolicyPage';
import { SectionPage } from '../setup/SectionPage';
import { UnsavedChangesProvider, useUnsavedCounts } from '../setup/unsavedChanges';
import { useConfirm } from '../common/Confirm';

const UsersRolesTab = React.lazy(() => import('../setup/users/UsersRolesTab').then((m) => ({ default: m.UsersRolesTab })));
const SgTargetsTab = React.lazy(() => import('../setup/sgTargets/SgTargetsTab').then((m) => ({ default: m.SgTargetsTab })));

const SECTION_ICONS: Record<SetupSection, React.ReactNode> = {
  organisation: <Network className="w-4 h-4" />,
  people: <Users className="w-4 h-4" />,
  equipment: <Cpu className="w-4 h-4" />,
  models: <Boxes className="w-4 h-4" />,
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
  models: 'models.tab',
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
  organisation: 'master', processes: 'master', equipment: 'master', models: 'master', people: 'master',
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

const UNSAVED_DOT = <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-blue-600 dark:bg-blue-400" />;

/** Leaving a section that holds unsaved changes asks first; the changes are dropped on yes. */
function useLeaveGuard(section: SetupSection) {
  const { t } = useLanguage();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const counts = useUnsavedCounts();
  return async (next: SetupSection) => {
    const n = counts[section] ?? 0;
    if (next === section) return;
    if (n && !(await confirm({ title: t('setup.unsaved.title'), message: t('setup.unsaved.message', { n }), confirmLabel: t('setup.unsaved.leave'), danger: true }))) return;
    navigate(setupPath(next));
  };
}

/** The group chips over the page: a chip opens the first section of its group. */
const GroupChips: React.FC<{ visible: SetupSection[]; active: SetupGroup; onOpen: (section: SetupSection) => void }> = ({ visible, active, onOpen }) => {
  const { t } = useLanguage();
  const inGroup = (group: SetupGroup) => visible.filter((id) => SECTION_GROUP[id] === group);
  const chips = SETUP_GROUPS.filter((group) => inGroup(group).length > 0).map((group) => ({ id: group, label: t(`setup.groups.${group}`) }));
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <FilterChips<SetupGroup> chips={chips} active={active} onChange={(group) => onOpen(inGroup(group)[0])} ariaLabel={t('setup.groups.label')} />
    </div>
  );
};

/**
 * Settings at /setup/:section (/settings is kept as a legacy redirect).
 * Group chips on top; each page shows its group's sections on its own toolbar, folded to icons
 * on narrow screens, a dot on a section with unsaved changes.
 */
export const SetupView: React.FC = () => (
  <UnsavedChangesProvider>
    <SetupScreen />
  </UnsavedChangesProvider>
);

const SetupScreen: React.FC = () => {
  const section = setupSectionFromSlug(useParams<{ section?: string }>().section);
  const visible = useVisibleSections();
  if (!section || !visible.includes(section)) return <Navigate to={setupPath('organisation')} replace />;
  return <SetupSectionView section={section} visible={visible} />;
};

const STANDALONE_SECTIONS = new Set<SetupSection>(['equipment', 'models']);

const SetupSectionView: React.FC<{ section: SetupSection; visible: SetupSection[] }> = ({ section, visible }) => {
  const { t } = useLanguage();
  const counts = useUnsavedCounts();
  const leave = useLeaveGuard(section);
  // EM No and Models live directly under the Sidebar's Equipment group (routes kept at /setup/* for compatibility).
  if (section === 'equipment') return <div className="animate-fadeIn"><EquipmentPage /></div>;
  if (section === 'models') return <div className="animate-fadeIn"><ModelsPage /></div>;
  const settingsVisible = visible.filter((id) => !STANDALONE_SECTIONS.has(id));
  const group = SECTION_GROUP[section];
  const sections: SectionTabs = {
    tabs: settingsVisible
      .filter((id) => SECTION_GROUP[id] === group)
      .map((id) => ({ id, label: t(SECTION_LABEL_KEYS[id]), icon: SECTION_ICONS[id], compact: true, trailing: counts[id] ? UNSAVED_DOT : undefined })),
    active: section,
    onChange: (id) => {
      const next = setupSectionFromSlug(id);
      if (next) void leave(next);
    },
    ariaLabel: t('setup.sections'),
  };
  return (
    <div className="animate-fadeIn space-y-2">
      <GroupChips visible={settingsVisible} active={group} onOpen={(next) => void leave(next)} />
      {section === 'organisation' && <OrganisationPage sections={sections} />}
      {section === 'processes' && <ProcessesPage sections={sections} />}
      {section === 'people' && <PeoplePage sections={sections} />}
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
