import React from 'react';
import { usePermissions } from '../../hooks/usePermissions';
import { useProcurement } from '../../context/ProcurementContext';
import { useLanguage } from '../../context/LanguageContext';
import { useReplenishment } from '../../context/ReplenishmentContext';

import { deliveryRisk } from '../../utils/progress';
import { NavView } from '../../types';
import { 
  Search, 
  LayoutDashboard, 
  FileCheck, 
  Settings, 
  ChevronLeft, 
  ChevronRight, 
  Layers,
  ShoppingCart,
  Lightbulb,
  Truck,
  PackageSearch,
  Activity,
  SlidersHorizontal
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

  const isReviewerRole = currentRole === 'APPROVER' || currentRole === 'ADMIN' || currentRole === 'AUDITOR';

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
  const dashboard: NavItem = {
    id: 'dashboard',
    label: t('nav.dashboard', 'Procurement Dashboard'),
    icon: <LayoutDashboard className="w-4 h-4" />,
  };

  const sourcingItems: NavItem[] = [
    lookup,
    ...(can.readReplenishment ? [suggestions] : []),
    ...(can.registerPurchases ? [register] : []),
  ];
  const overviewItems: NavItem[] = can.readRequisitions ? [dashboard] : [];
  const poTracking: NavItem = { id: 'po-tracking', label: t('nav.poTracking', 'PO tracking'), icon: <PackageSearch className="w-4 h-4" /> };
  const trackingItems: NavItem[] = [
    ...(can.readRequisitions ? [...(isReviewerRole ? [review] : []), progress] : []),
    ...(can.readEmsPo ? [poTracking] : []),
  ];
  // The new Settings goes to the same users as the old one while both exist.
  const canOpenSettings = can.editMasterData || can.editEmNo || can.editLines || can.grantRoles || can.editPersonnel ||
    can.editReasons || can.editSg || can.editSourcing;
  const systemItems: NavItem[] = [
    ...(canOpenSettings
      ? [
          { id: 'settings' as NavView, label: t('nav.settings', 'Settings & Policy'), icon: <Settings className="w-4 h-4" /> },
          { id: 'setup' as NavView, label: t('nav.setup', 'Settings (new)'), icon: <SlidersHorizontal className="w-4 h-4" /> },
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
      className={`fixed top-0 left-0 z-40 h-screen bg-surface dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col justify-between transition-all duration-300 select-none shadow-sm ${
        isSidebarCollapsed ? 'w-20' : 'w-64'
      }`}
    >
      {/* 1. Header & Brand Block */}
      <div className="flex flex-col">
        <div className="h-16 flex items-center justify-between px-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-3 overflow-hidden">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-sm shrink-0">
              <Layers className="w-5 h-5" />
            </div>
            {!isSidebarCollapsed && (
              <div className="min-w-0">
                <span className="font-bold text-sm text-slate-900 dark:text-slate-100 tracking-tight block truncate">
                  Procurement Web
                </span>
                <span className="text-[10px] uppercase font-bold text-blue-600 dark:text-blue-400 block tracking-wider truncate">
                  OpsFlow Enterprise
                </span>
              </div>
            )}
          </div>

          <button
            onClick={() => setIsSidebarCollapsed(prev => !prev)}
            aria-label="Toggle Sidebar"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors dark:text-slate-400"
          >
            {isSidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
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
                      className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition-all relative ${
                        isActive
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
          className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors ${
            isSidebarCollapsed ? 'justify-center px-0' : ''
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
