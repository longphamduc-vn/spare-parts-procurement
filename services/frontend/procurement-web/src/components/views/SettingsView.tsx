import React, { Suspense } from 'react';
import { usePermissions } from '../../hooks/usePermissions';
import { useNavigate, useParams } from 'react-router-dom';
import { settingsPathForTab, settingsTabFromSlug, type SettingsTab } from '../../routes/config';
import { useProcurement } from '../../context/ProcurementContext';
import { MasterDataLinks } from './settings/MasterDataLinks';
import { MasterSyncBanner } from './settings/MasterSyncBanner';
import { useMasterData } from '../../context/MasterDataContext';

import { ReadOnlyNotice, Tabs } from '../common/Tabs';
import { useLanguage } from '../../context/LanguageContext';

const PersonnelSection = React.lazy(() => import('./settings/PersonnelSection').then((m) => ({ default: m.PersonnelSection })));
const ReasonsSection = React.lazy(() => import('./settings/ReasonsSection').then((m) => ({ default: m.ReasonsSection })));
const OverdueAlertsTab = React.lazy(() => import('./settings/OverdueAlertsTab').then((m) => ({ default: m.OverdueAlertsTab })));
const SgTargetsTab = React.lazy(() => import('./settings/SgTargetsTab').then((m) => ({ default: m.SgTargetsTab })));
const SourcingTab = React.lazy(() => import('./settings/SourcingTab').then((m) => ({ default: m.SourcingTab })));
const ItemCatalogTab = React.lazy(() => import('./settings/ItemCatalogTab').then((m) => ({ default: m.ItemCatalogTab })));
const OrganisationTab = React.lazy(() => import('./settings/OrganisationTab').then((m) => ({ default: m.OrganisationTab })));
const LinesEquipmentTab = React.lazy(() => import('./settings/LinesEquipmentTab').then((m) => ({ default: m.LinesEquipmentTab })));
const UsersRolesTab = React.lazy(() => import('./settings/UsersRolesTab').then((m) => ({ default: m.UsersRolesTab })));
const DepartmentsTab = React.lazy(() => import('./settings/DepartmentsTab').then((m) => ({ default: m.DepartmentsTab })));
const EmsSyncTab = React.lazy(() => import('./settings/emsSync/EmsSyncTab').then((m) => ({ default: m.EmsSyncTab })));
const SsoDiagnosticPanel = React.lazy(() => import('../auth/SsoDiagnosticPanel').then((m) => ({ default: m.SsoDiagnosticPanel })));
import {
  Users,
  Tag,
  Clock,
  Cpu,
  KeyRound,
  UserCog,
  Network,
  Package,
  Target,
  Mail,
  Building2,
  Lock,
  CloudDownload,
} from 'lucide-react';

/** Settings tabs in groups: linked master data, people, purchase policy, system. */
const TAB_GROUPS: { id: string; label: string; tabs: SettingsTab[] }[] = [
  { id: 'MASTER', label: 'Master data', tabs: ['DEPARTMENTS', 'ORG', 'EQUIPMENT', 'ITEMS'] },
  { id: 'PEOPLE', label: 'People', tabs: ['PERSONNEL'] },
  { id: 'POLICY', label: 'Purchase policy', tabs: ['DEMAND_REASONS', 'ALERTS', 'SG_TARGETS', 'SOURCING'] },
  { id: 'SYSTEM', label: 'System', tabs: ['USERS', 'EMS_SYNC', 'SSO_LOGIN'] },
];

export const SettingsView: React.FC = () => {
  const { demandReasons, teamsList, personnelList, emNoList } = useProcurement();
  const { departments, processes, parts, units, lines } = useMasterData();
  const { t } = useLanguage();
  const perms = usePermissions();

  // Active navigation tab synced with /settings/:tab
  const { tab: tabSlug } = useParams<{ tab?: string }>();
  const navigate = useNavigate();
  const activeTab: SettingsTab = settingsTabFromSlug(tabSlug);
  const setActiveTab = (next: SettingsTab) => navigate(settingsPathForTab(next));
  const isMasterTab = activeTab === 'ORG' || activeTab === 'EQUIPMENT';

  const TAB_INFO: Record<SettingsTab, { label: string; icon: React.ReactNode }> = {
    DEPARTMENTS: { label: `${t('settings.tabDepartments', 'Departments')} (${departments.length})`, icon: <Building2 className="w-4 h-4" /> },
    ORG: { label: `${t('settings.tabOrg', 'Organisation & Processes')} (${processes.length + teamsList.length + parts.length + units.length})`, icon: <Network className="w-4 h-4" /> },
    EQUIPMENT: { label: `${t('settings.tabEquipment', 'Lines & Equipment')} (${lines.length + emNoList.length})`, icon: <Cpu className="w-4 h-4" /> },
    ITEMS: { label: t('settings.tabItems', 'Items'), icon: <Package className="w-4 h-4" /> },
    PERSONNEL: { label: `${t('settings.tabPersonnel', 'Personnel')} (${personnelList.length})`, icon: <Users className="w-4 h-4" /> },
    DEMAND_REASONS: { label: `${t('settings.tabReasons', 'Purchase Reasons')} (${demandReasons.length})`, icon: <Tag className="w-4 h-4" /> },
    ALERTS: { label: t('settings.tabAlerts', 'Overdue alerts'), icon: <Clock className="w-4 h-4" /> },
    SG_TARGETS: { label: t('settings.tabSg', 'SG targets'), icon: <Target className="w-4 h-4" /> },
    SOURCING: { label: t('settings.tabSourcing', 'Master Code & Purchaser'), icon: <Mail className="w-4 h-4" /> },
    USERS: { label: t('users.title', 'Users & roles'), icon: <UserCog className="w-4 h-4" /> },
    SSO_LOGIN: { label: t('ssoDiag.title', 'SSO diagnostic'), icon: <KeyRound className="w-4 h-4" /> },
    EMS_SYNC: { label: t('emsSync.tab', 'EMS sync'), icon: <CloudDownload className="w-4 h-4" /> },
  };
  const groupLabel = (id: string, fallback: string) =>
    t(
      id === 'MASTER'
        ? 'settings.groupMaster'
        : id === 'PEOPLE'
          ? 'settings.groupPeople'
          : id === 'POLICY'
            ? 'settings.groupPolicy'
            : 'settings.groupSystem',
      fallback,
    );
  // Users & roles: only for an ADMIN signed in to procurement-api (the server checks it too).
  // ADMIN grants roles; the LEC places the people of their department.
  const canManageUsers = perms.grantRoles || perms.editPersonnel;
  // Tabs the user only reads carry a lock (the server refuses their changes too).
  const canEditTab: Record<SettingsTab, boolean> = {
    DEPARTMENTS: perms.editDepartments,
    ORG: perms.editMasterData || perms.editLines,
    EQUIPMENT: perms.editEmNo || perms.editLines,
    ITEMS: perms.loadItems,
    PERSONNEL: perms.editPersonnel,
    DEMAND_REASONS: perms.editReasons,
    ALERTS: perms.editAlerts,
    SG_TARGETS: perms.editSg,
    SOURCING: perms.editSourcing,
    USERS: canManageUsers,
    SSO_LOGIN: true,
    EMS_SYNC: perms.syncEmsPo,
  };

  const tabGroups = TAB_GROUPS.map((g) => ({
    ...g,
    // Users & roles and EMS sync are hidden from those who cannot use them (the server refuses too).
    tabs: g.tabs.filter((tab) => (tab !== 'USERS' || canManageUsers) && (tab !== 'EMS_SYNC' || perms.syncEmsPo)),
  }));
  const group = tabGroups.find((g) => g.tabs.includes(activeTab)) ?? tabGroups[0];

  return (
    <div className="space-y-4 animate-fadeIn">


      {/* Tab groups, then the tabs of the open group */}
      <Tabs
        variant="segmented"
        ariaLabel={t('settings.groups', 'Settings groups')}
        active={group.id}
        onChange={(id) => setActiveTab(tabGroups.find((g) => g.id === id)!.tabs[0])}
        tabs={tabGroups.map((g) => ({ id: g.id, label: groupLabel(g.id, g.label) }))}
      />
      <Tabs<SettingsTab>
        ariaLabel={groupLabel(group.id, group.label)}
        active={activeTab}
        onChange={setActiveTab}
        tabs={group.tabs.map((id) => ({
          id,
          label: TAB_INFO[id].label,
          icon: TAB_INFO[id].icon,
          trailing: !canEditTab[id] && <Lock className="w-3 h-3 text-slate-400" aria-label={t('settings.readOnlyTab', 'Read only')} />,
        }))}
      />

      {isMasterTab && (
        <>
          <MasterSyncBanner />
          <MasterDataLinks active={activeTab} onOpen={setActiveTab} />
          {!(activeTab === 'EQUIPMENT' ? perms.editEmNo || perms.editLines : perms.editMasterData || perms.editLines) && (
            <ReadOnlyNotice>
              {activeTab === 'EQUIPMENT'
                ? t('settings.readOnlyEquipment', 'Lines are maintained by ADMIN; EM Nos by LEC and engineers.')
                : t('settings.readOnlyOrg', 'Processes are maintained by ADMIN; teams, parts and units by LEC.')}
            </ReadOnlyNotice>
          )}
        </>
      )}

      {/* Tab Panels */}
      <Suspense fallback={<div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">Loading tab...</div>}>
        {activeTab === 'DEPARTMENTS' && <DepartmentsTab canEdit={perms.editDepartments} />}
        {activeTab === 'ORG' && <OrganisationTab canEdit={perms.editMasterData} canEditProcesses={perms.editLines} />}
        {activeTab === 'EQUIPMENT' && <LinesEquipmentTab canEditLines={perms.editLines} canEditEmNo={perms.editEmNo} />}
        {activeTab === 'ITEMS' && <ItemCatalogTab />}
        {activeTab === 'SG_TARGETS' && <SgTargetsTab />}
        {activeTab === 'SOURCING' && <SourcingTab />}
        {activeTab === 'PERSONNEL' && <PersonnelSection />}
        {activeTab === 'DEMAND_REASONS' && <ReasonsSection />}
        {activeTab === 'ALERTS' && <OverdueAlertsTab canEdit={perms.editAlerts} />}
        {activeTab === 'USERS' && canManageUsers && <UsersRolesTab />}
        {activeTab === 'EMS_SYNC' && perms.syncEmsPo && <EmsSyncTab />}
        {activeTab === 'SSO_LOGIN' && (
          <section className="max-w-3xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-surface dark:bg-slate-900 p-5">
            <SsoDiagnosticPanel />
          </section>
        )}
      </Suspense>

    </div>
  );
};
