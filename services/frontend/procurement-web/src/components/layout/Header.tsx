import React, { useEffect } from 'react';
import { usePermissions } from '../../hooks/usePermissions';
import { useProcurement } from '../../context/ProcurementContext';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { useReplenishment } from '../../context/ReplenishmentContext';
import { useMasterData } from '../../context/MasterDataContext';
import { useAuth } from '../../context/AuthContext';
import { usersApi } from '../../services/procurementApi';
import { OverdueAlerts } from './OverdueAlerts';
import { ANY_PROCESS, isAnyProcess, processLabel } from '../../utils/masterData';
import { ROLE_ORDER, roleLabel } from '../../utils/permissions';
import { UserRole, TeamType, ProcessType } from '../../types';
import { 
  ShieldCheck, 
  Users, 
  Workflow, 
  Sun, 
  CloudMoon,
  Moon, 
  Crown,
  Globe,
  LogOut,
  ShoppingCart
} from 'lucide-react';

export const Header: React.FC = () => {
  const { 
    activeView, 
    currentRole, 
    setCurrentRole, 
    currentTeam, 
    setCurrentTeam, 
    currentProcess, 
    setCurrentProcess,
    currentUser,
    teamsList,
    setActiveView,
    leadWide,
    setLeadWide,
  } = useProcurement();
  const { cart } = useReplenishment();

  const { theme, toggleTheme } = useTheme();
  const { session, signOut, getToken, config: authConfig } = useAuth();
  const { language, toggleLanguage, t } = useLanguage();

  const can = usePermissions();
  const roles = ROLE_ORDER;
  // Signed in, only an ADMIN may switch (to look at the app as another role).
  const canSwitchRole = !session || session.role === 'ADMIN';
  
  // Processes and their names come from Settings > Processes.
  const processes: { code: ProcessType; label: string }[] = useMasterData()
    .processes.filter((p) => p.active)
    .map((p) => ({ code: p.code as ProcessType, label: processLabel(p) }));
  // The team LEC (and admin) look after every process: they may pick all of them at once.
  const canPickAll = currentRole === 'APPROVER' || currentRole === 'ADMIN';
  if (canPickAll) processes.unshift({ code: ANY_PROCESS, label: t('header.allProcesses') });
  // Back to one process when the role can no longer pick all; default to All processes for LEC/Admin.
  useEffect(() => {
    if (canPickAll && !isAnyProcess(currentProcess)) {
      setCurrentProcess(ANY_PROCESS);
    } else if (!canPickAll && isAnyProcess(currentProcess) && processes[0]) {
      setCurrentProcess(processes[0].code);
    }
  }, [canPickAll]); // eslint-disable-line react-hooks/exhaustive-deps

  // Signed in, start from the user's position kept by procurement-api (team and process).
  const position = session?.position;
  useEffect(() => {
    if (!position) return;
    if (position.team_id && teamsList.some((tm) => tm.id === position.team_id)) setCurrentTeam(position.team_id as TeamType);
    if (position.process && !canPickAll) setCurrentProcess(position.process as ProcessType);
  }, [position?.team_id, position?.process]); // eslint-disable-line react-hooks/exhaustive-deps

  /** An engineer's process is their position: keep it in procurement-api too. */
  const changeProcess = (code: ProcessType) => {
    setCurrentProcess(code);
    const token = getToken();
    if (!session || !token || session.role !== 'REQUESTOR' || isAnyProcess(code)) return;
    usersApi.setPosition(token, session.user.sso_id, { process: code }).catch(() => undefined);
  };

  // Dynamically configured teams from Settings
  const teams = teamsList.map(t => ({ code: t.id, label: t.name }));

  const getViewTitle = () => {
    switch (activeView) {
      case 'qcode-lookup':
        return {
          title: t('header.qcodeTitle', 'Q-Code Verification & Interlock Engine'),
          subtitle: t('header.qcodeSubtitle', 'Direct component audit, 10-guardrail verification & purchase requisition')
        };
      case 'suggestions':
        return {
          title: t('header.suggestionsTitle', 'Purchase Suggestions'),
          subtitle: t('header.suggestionsSubtitle', 'What to buy and why: periodic and minimum stock rules, substitute groups')
        };
      case 'purchase-prep':
        return {
          title: t('header.purchasePrepTitle', 'Purchase Registration'),
          subtitle: t('header.purchasePrepSubtitle', 'Purchase prep list: reason, usage plan and EM No applied in bulk, then submit')
        };
      case 'progress':
        return {
          title: t('header.progressTitle', 'Progress Tracking'),
          subtitle: t('header.progressSubtitle', 'Review, EMS PO and receiving status, usage plan, ETD and ETA')
        };
      case 'po-tracking':
        return {
          title: t('header.poTrackingTitle', 'PO tracking'),
          subtitle: t('header.poTrackingSubtitle', 'PO lines from EMS: status, received quantity and actual price'),
        };
      case 'dashboard':
        return {
          title: t('header.dashboardTitle', 'Procurement Intelligence Dashboard'),
          subtitle: t('header.dashboardSubtitle', 'Spending velocity, interlock alerts & overdue queue')
        };
      case 'requisitions':
        return {
          title: t('header.requisitionsReviewerTitle', 'Requisitions'),
          subtitle: t('header.requisitionsSubtitle', 'Lifecycle tracking, 4-Option Decision Matrix & response deadlines')
        };
      case 'settings':
        return {
          title: t('header.settingsTitle', 'System Configuration & Governance'),
          subtitle: t('header.settingsSubtitle', 'Overdue alerts, interlock rules & offline database sync')
        };
      case 'setup':
        return {
          title: t('header.setupTitle', 'Settings (new)'),
          subtitle: t('header.setupSubtitle', 'Master data, people and policy, one section per tab')
        };
      case 'ops':
        return {
          title: t('header.opsTitle', 'Operations'),
          subtitle: t('header.opsSubtitle', 'ops-workflow runs, steps, logs and workflows (super admins)')
        };
      default:
        return {
          title: t('header.defaultTitle', 'Procurement Operations'),
          subtitle: t('header.defaultSubtitle', 'Enterprise materials workflow platform')
        };
    }
  };

  const viewInfo = getViewTitle();

  return (
    <header className="sticky top-0 z-30 bg-surface/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 transition-colors shadow-sm">
      <div className="px-4 sm:px-6 py-2 flex items-center justify-between gap-3">
        {/* Left Side: Current View Title & Mode */}
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="font-bold text-sm sm:text-base text-slate-900 dark:text-slate-100 tracking-tight truncate">
                {viewInfo.title}
              </h2>
              {authConfig?.ems_simulated && (
                <span
                  data-testid="simulated-ems-badge"
                  title={t('header.simulatedEmsHint', 'EMS and SSO settings point at ems-simulation: this is not real EMS data')}
                  className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wider bg-fuchsia-100 dark:bg-fuchsia-950/70 text-fuchsia-700 dark:text-fuchsia-300 border border-fuchsia-300 dark:border-fuchsia-800 shrink-0"
                >
                  {t('header.simulatedEmsBadge', 'SIMULATED EMS')}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate hidden lg:block">
              {viewInfo.subtitle}
            </p>
          </div>
        </div>

        {/* Right Side: Context Selectors, User & Quick Controls */}
        <div className="flex items-center justify-end gap-1.5 shrink-0">
          {/* 1. Process Selector */}
          <div
            className="hidden xl:flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs"
            title="Process"
          >
            <Workflow className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
            <select
              aria-label="Process"
              value={currentProcess}
              onChange={(e) => changeProcess(e.target.value as ProcessType)}
              className="bg-transparent font-semibold text-slate-800 dark:text-slate-200 outline-none cursor-pointer text-xs max-w-[140px] truncate"
            >
              {processes.map((p) => (
                <option key={p.code} value={p.code} className="bg-surface dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                  {p.label}
                </option>
              ))}
            </select>
          </div>

          {/* 2. Team Selector (locked to own team when signed in as non-Admin) */}
          {session && !canSwitchRole ? (
            <div
              className="hidden lg:flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs"
              title="Team"
            >
              <Users className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
              <span className="font-semibold text-slate-800 dark:text-slate-200 max-w-[170px] truncate">
                {teams.find((t) => t.code === currentTeam)?.label ?? currentTeam}
              </span>
              {session.role === 'AUDITOR' && session.position?.part && (
                <label className="ml-1 inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400" title={t('header.wholeTeamTip')}>
                  <input type="checkbox" checked={leadWide} onChange={(e) => setLeadWide(e.target.checked)} />
                  {t('header.wholeTeam')}
                </label>
              )}
            </div>
          ) : (
            <div
              className="hidden lg:flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs"
              title="Team"
            >
              <Users className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
              <select
                aria-label="Team"
                value={currentTeam}
                onChange={(e) => setCurrentTeam(e.target.value as TeamType)}
                className="bg-transparent font-semibold text-slate-800 dark:text-slate-200 outline-none cursor-pointer text-xs max-w-[170px] truncate"
              >
                {teams.map((t) => (
                  <option key={t.code} value={t.code} className="bg-surface dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* 3. Role / View as */}
          {session && !canSwitchRole ? (
            <div
              data-testid="header-role"
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
              <span className="font-bold text-blue-600 dark:text-blue-400">{roleLabel(currentRole)}</span>
            </div>
          ) : (
            <div
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs"
              title={session ? t('users.viewAs', 'View as') : 'Role'}
            >
              <ShieldCheck className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
              <select
                aria-label={session ? t('users.viewAs', 'View as') : 'Role'}
                value={currentRole}
                onChange={(e) => setCurrentRole(e.target.value as UserRole)}
                className="bg-transparent font-bold text-blue-600 dark:text-blue-400 outline-none cursor-pointer text-xs"
              >
                {roles.map((r) => (
                  <option key={r} value={r} className="bg-surface dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-medium">
                    {roleLabel(r)}
                  </option>
                ))}
              </select>
              {session && currentRole !== session.role && (
                <span className="ml-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300 text-[10px] font-bold" title={t('header.viewOnlyTip')}>
                  {t('header.viewOnly')}
                </span>
              )}
            </div>
          )}

          {/* 4. Signed-in / Persona User */}
          {session ? (
            <div
              data-testid="header-user"
              className="flex items-center gap-1.5 pl-2 pr-1 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800/70 text-xs"
              title={t('auth.sessionUntil', 'Session valid until {{time}}', {
                time: new Date(session.expires_at).toLocaleString(),
              })}
            >
              <div className="w-6 h-6 rounded-md bg-blue-600 text-white flex items-center justify-center font-bold text-[10px] shrink-0">
                {(session.user.employee_name || session.user.sso_id).charAt(0).toUpperCase()}
              </div>
              <div className="leading-tight hidden md:block">
                <div className="font-bold text-slate-900 dark:text-slate-100 text-[11px] flex items-center gap-1 whitespace-nowrap">
                  {session.user.employee_number && (
                    <span className="font-mono text-blue-700 dark:text-blue-300">{session.user.employee_number}</span>
                  )}
                  <span className="max-w-[130px] truncate">{session.user.employee_name || session.user.sso_id}</span>
                  {session.is_super_admin && (
                    <span title={t('users.superAdmin', 'Super admin')}>
                      <Crown className="w-3 h-3 text-amber-700 dark:text-amber-400" aria-label={t('users.superAdmin', 'Super admin')} />
                    </span>
                  )}
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 max-w-[170px] truncate">
                  <span className="font-mono">{session.user.sso_id}</span>
                  {session.user.department_name && <span> · {session.user.department_name}</span>}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void signOut()}
                title={t('auth.signOut', 'Sign out')}
                aria-label={t('auth.signOut', 'Sign out')}
                className="p-1 rounded-md text-slate-500 hover:text-rose-600 hover:bg-white dark:hover:bg-slate-800 transition-colors dark:text-slate-400"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800/70 text-xs">
              <div className="w-6 h-6 rounded-md bg-blue-600 text-white flex items-center justify-center font-bold text-[10px] shrink-0">
                {currentUser.name.charAt(0)}
              </div>
              <div className="leading-tight hidden md:block">
                <div className="font-bold text-slate-900 dark:text-slate-100 text-[11px] flex items-center gap-1 whitespace-nowrap">
                  <span className="font-mono text-blue-700 dark:text-blue-300">{currentUser.employeeId}</span>
                  <span>·</span>
                  <span className="max-w-[130px] truncate">{currentUser.name}</span>
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  {currentRole === 'REQUESTOR'
                    ? t('header.requestorPersona', 'Requestor (Line Eng)')
                    : t('header.reviewerPersona', 'LEC Technical Reviewer')}
                </div>
              </div>
            </div>
          )}

          {/* Purchase prep cart */}
          {can.registerPurchases && (
            <button
              type="button"
              onClick={() => setActiveView('purchase-prep')}
              title={t('header.cartTitle', 'Purchase prep')}
              aria-label={`${t('header.cartTitle', 'Purchase prep')}${cart.length ? ` (${cart.length})` : ''}`}
              className="relative p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-colors"
            >
              <ShoppingCart className="w-4 h-4" />
              {cart.length > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center">
                  {cart.length}
                </span>
              )}
            </button>
          )}

          {/* Language Switcher (EN / VI) */}
          <button
            type="button"
            onClick={toggleLanguage}
            title={t('header.switchLanguage')}
            className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 transition-colors"
          >
            <Globe className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
            <span className="uppercase text-[11px] font-mono">
              {language}
            </span>
          </button>

          <OverdueAlerts />

          {/* Theme Switcher Button (Light -> Dim -> Dark) */}
          <button
            onClick={toggleTheme}
            title={`Theme: ${theme === 'dim' ? 'Soft / Dim' : theme === 'dark' ? 'Dark' : 'Light'}`}
            aria-label={`Toggle Color Theme (current: ${theme})`}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
          >
            {theme === 'dark' ? (
              <Moon className="w-4 h-4 text-blue-300" />
            ) : theme === 'dim' ? (
              <CloudMoon className="w-4 h-4 text-amber-300" />
            ) : (
              <Sun className="w-4 h-4 text-amber-700" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
};
