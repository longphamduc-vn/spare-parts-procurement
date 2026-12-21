import React from 'react';
import { usePermissions } from '../../hooks/usePermissions';
import { useAuth } from '../../context/AuthContext';
import { useProcurement } from '../../context/ProcurementContext';
import { useLanguage } from '../../context/LanguageContext';
import { useReplenishment } from '../../context/ReplenishmentContext';

import { deliveryRisk } from '../../utils/progress';
import { NavView } from '../../types';
import { BrandLogo } from './BrandLogo';
import {
  Search,
  LayoutDashboard,
  FileCheck,
  Settings,
  ChevronLeft,
  ChevronRight,
  ShoppingCart,
  Lightbulb,
  Truck,
  Activity,
  ListTree
} from 'lucide-react';

export const Sidebar: React.FC = () => {
  const {
    activeView,
    setActiveView,
    isSidebarCollapsed,
    setIsSidebarCollapsed,
    currentRole,
    currentUser,
    requisitions
  } = useProcurement();

  const { t } = useLanguage();
  const { actionableCount, cart } = useReplenishment();

  // Count requests needing review or feedback
  const pendingReviewCount = requisitions.filter(
    (r) => r.status === 'UNDER_REVIEW' || r.status === 'FEEDBACK_PENDING' || r.status === 'SUBMITTED' || r.status === 'PENDING'
  ).length;

  const { session } = useAuth();
  const isReviewerRole = currentRole === 'LEC' || currentRole === 'ADMIN' || !!session?.is_lead;

  const can = usePermissions();
  const lateCount = requisitions.filter(
    (r) => (currentRole !== 'REQUESTOR' || r.requestorEmployeeId === currentUser.employeeId) && deliveryRisk(r) === 'LATE',
  ).length;

  type NavItem = { id: NavView; label: string; badge?: number; badgeColor?: string; icon: React.ReactNode };
  const lookup: NavItem = {
    id: 'qcode-lookup',
    label: t('nav.qcodeLookup', 'Part Lookup'),
    icon: <Search className="w-4 h-4" />,
  };
  const suggestions: NavItem = {
    id: 'suggestions',
    label: t('nav.suggestions', 'Purchase Suggestions'),
    badge: actionableCount > 0 ? actionableCount : undefined,
    badgeColor: 'bg-rose-600 text-white',
    icon: <Lightbulb className="w-4 h-4" />,
  };
  const register: NavItem = {
    id: 'purchase-prep',
    label: t('nav.purchasePrep', 'Purchase Registration'),
    badge: cart.length > 0 ? cart.length : undefined,
    badgeColor: 'bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-300',
    icon: <ShoppingCart className="w-4 h-4" />,
  };
  const progress: NavItem = {
    id: 'progress',
    label: t('nav.progress', 'Progress Tracking'),
    badge: lateCount > 0 ? lateCount : undefined,
    badgeColor: 'bg-rose-600 text-white',
    icon: <Truck className="w-4 h-4" />,
  };
  const review: NavItem = {
    id: 'requisitions',
    label: t('nav.requisitionsReviewer', 'Requisitions'),
    badge: pendingReviewCount > 0 ? pendingReviewCount : undefined,
    badgeColor: 'bg-amber-700 text-white',
    icon: <FileCheck className="w-4 h-4" />,
  };
  // Every signed-in user reads the EBOM; it lives on the server only.
  const ebom: NavItem = {
    id: 'ebom',
    label: t('nav.ebom'),
    icon: <ListTree className="w-4 h-4" />,
  };
  const dashboard: NavItem = {
    id: 'dashboard',
    label: t('nav.dashboard', 'Procurement Dashboard'),
    icon: <LayoutDashboard className="w-4 h-4" />,
  };

  const sourcingItems: NavItem[] = [
    lookup,
    ...(session ? [ebom] : []),
    ...(can.readReplenishment ? [suggestions] : []),
    ...(can.registerPurchases ? [register] : []),
  ];
  const overviewItems: NavItem[] = can.readRequisitions ? [dashboard] : [];
  // Progress holds the EMS PO lines tab too (ADMIN, LEC).
  const trackingItems: NavItem[] = [
    ...(can.readRequisitions && isReviewerRole ? [review] : []),
    ...(can.readRequisitions || can.readEmsPo ? [progress] : []),
  ];
  // Settings: whoever keeps master data, people, roles or purchasing policy.
  const canOpenSettings = can.editMasterData || can.editEmNo || can.editLines || can.grantRoles || can.editPersonnel ||
    can.editReasons || can.editSg || can.editSourcing;
  const systemItems: NavItem[] = [
    ...(canOpenSettings
      ? [
        { id: 'setup' as NavView, label: t('nav.setup', 'Settings'), icon: <Settings className="w-4 h-4" /> },
      ]
      : []),
    ...(can.readOps ? [{ id: 'ops' as NavView, label: t('nav.ops', 'Operations'), icon: <Activity className="w-4 h-4" /> }] : []),
  ];
  const sections: { title: string; items: NavItem[] }[] = [
    { title: t('nav.groupOverview'), items: overviewItems },
    { title: t('nav.groupSourcing'), items: sourcingItems },
    { title: t('nav.groupReview'), items: trackingItems },
    { title: t('nav.groupSystem'), items: systemItems },
  ].filter((s) => s.items.length > 0);

  return (
    <aside
      className={`fixed top-0 left-0 z-40 h-screen bg-surface dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col justify-between transition-all duration-300 select-none shadow-sm ${isSidebarCollapsed ? 'w-20' : 'w-64'
        }`}
    >
      {/* 1. Header & Brand Block */}
      <div className="flex flex-col">
        <div className={`relative h-16 flex items-center border-b border-slate-200 dark:border-slate-800 ${isSidebarCollapsed ? 'justify-center px-2' : 'justify-between gap-2 px-4'}`}>
          {isSidebarCollapsed ? (
            <button
              type="button"
              onClick={() => setIsSidebarCollapsed(false)}
              aria-label={t('nav.expandSidebar', 'Expand sidebar')}
              title={t('nav.expandSidebar', 'Expand sidebar')}
              className="rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            >
              <BrandLogo
                collapsed
                title={t('nav.appTitle', 'EMS AutoOps')}
                subtitle={t('nav.appSubtitle', 'EMS Automation')}
              />
            </button>
          ) : (
            <BrandLogo
              collapsed={false}
              title={t('nav.appTitle', 'EMS AutoOps')}
              subtitle={t('nav.appSubtitle', 'EMS Automation')}
            />
          )}

          {isSidebarCollapsed ? (
            <button
              type="button"
              onClick={() => setIsSidebarCollapsed(false)}
              aria-label={t('nav.expandSidebar', 'Expand sidebar')}
              title={t('nav.expandSidebar', 'Expand sidebar')}
              className="absolute -right-3 top-5 z-50 w-6 h-6 rounded-full bg-surface dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-sm flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white transition-colors"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setIsSidebarCollapsed(true)}
              aria-label={t('nav.collapseSidebar', 'Collapse sidebar')}
              className="p-1.5 rounded-lg shrink-0 text-slate-500 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors dark:text-slate-400"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* 2. Navigation Menu */}
        <div className="p-3 space-y-4 mt-1 overflow-y-auto flex-1">
          {sections.map((section) => (
            <div key={section.title}>
              {!isSidebarCollapsed && (
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 px-3 mb-1.5">
                  {section.title}
                </div>
              )}
              <nav className="space-y-1">
                {section.items.map((item) => {
                  const isActive = activeView === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => setActiveView(item.id)}
                      className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition-all relative ${isActive
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/60'
                        } ${isSidebarCollapsed ? 'justify-center px-0' : ''}`}
                      title={isSidebarCollapsed ? item.label : undefined}
                    >
                      <span className="shrink-0">{item.icon}</span>
                      {!isSidebarCollapsed && (
                        <span className="truncate flex-1 text-left">{item.label}</span>
                      )}
                      {!isSidebarCollapsed && item.badge !== undefined && (
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${isActive ? 'bg-white dark:bg-white text-blue-600' : item.badgeColor}`}>
                          {item.badge}
                        </span>
                      )}
                      {isSidebarCollapsed && item.badge !== undefined && (
                        <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-amber-500" />
                      )}
                    </button>
                  );
                })}
              </nav>
            </div>
          ))}
        </div>
      </div>

      {/* 3. Compact Collapse Footer */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setIsSidebarCollapsed(prev => !prev)}
          className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors ${isSidebarCollapsed ? 'justify-center px-0' : ''
            }`}
          title={isSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {isSidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          {!isSidebarCollapsed && <span>{t('nav.collapseSidebar', 'Collapse sidebar')}</span>}
        </button>
      </div>
    </aside>
  );
};
