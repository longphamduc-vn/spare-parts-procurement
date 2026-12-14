import type { NavView } from '../types/navigation';

export type SettingsTab = 'DEPARTMENTS' | 'ORG' | 'EQUIPMENT' | 'ITEMS' | 'PERSONNEL' | 'DEMAND_REASONS' | 'ALERTS' | 'SG_TARGETS' | 'SOURCING' | 'USERS' | 'SSO_LOGIN';

export const ROUTES = {
  ROOT: '/',
  QCODE_LOOKUP: '/qcode-lookup',
  SUGGESTIONS: '/suggestions',
  PURCHASE_PREP: '/purchase-prep',
  PROGRESS: '/progress',
  DASHBOARD: '/dashboard',
  REQUISITIONS: '/requisitions',
  SETTINGS: '/settings',
  OPS: '/ops',
} as const;

export const VIEW_PATHS: Record<NavView, string> = {
  'qcode-lookup': ROUTES.QCODE_LOOKUP,
  suggestions: ROUTES.SUGGESTIONS,
  'purchase-prep': ROUTES.PURCHASE_PREP,
  progress: ROUTES.PROGRESS,
  dashboard: ROUTES.DASHBOARD,
  requisitions: ROUTES.REQUISITIONS,
  settings: `${ROUTES.SETTINGS}/organisation`,
  ops: `${ROUTES.OPS}/dashboard`,
};

export const SETTINGS_TAB_SLUGS: Record<SettingsTab, string> = {
  DEPARTMENTS: 'departments',
  ORG: 'organisation',
  EQUIPMENT: 'equipment',
  ITEMS: 'items',
  PERSONNEL: 'personnel',
  DEMAND_REASONS: 'reasons',
  ALERTS: 'alerts',
  SG_TARGETS: 'sg',
  SOURCING: 'sourcing',
  USERS: 'users',
  SSO_LOGIN: 'sso',
};

const SLUG_TO_SETTINGS_TAB: Record<string, SettingsTab> = Object.fromEntries(
  (Object.entries(SETTINGS_TAB_SLUGS) as [SettingsTab, string][]).map(([tab, slug]) => [slug, tab]),
);

export function pathForView(view: NavView): string {
  return VIEW_PATHS[view] ?? ROUTES.QCODE_LOOKUP;
}

export function viewFromPath(pathname: string): NavView {
  const seg = pathname.replace(/^\/+/, '').split('/')[0]?.toLowerCase() ?? '';
  const valid: NavView[] = [
    'qcode-lookup',
    'suggestions',
    'purchase-prep',
    'progress',
    'dashboard',
    'requisitions',
    'settings',
    'ops',
  ];
  return valid.includes(seg as NavView) ? (seg as NavView) : 'qcode-lookup';
}

export function settingsTabFromSlug(slug?: string): SettingsTab {
  if (!slug) return 'ORG';
  return SLUG_TO_SETTINGS_TAB[slug.toLowerCase()] ?? 'ORG';
}

export function settingsPathForTab(tab: SettingsTab): string {
  return `${ROUTES.SETTINGS}/${SETTINGS_TAB_SLUGS[tab]}`;
}

/** Tabs of the Operations area (super admins); `run` is the run inspector. */
export const OPS_TABS = ['dashboard', 'runs', 'run', 'workflows', 'connectors', 'database'] as const;
export type OpsTab = (typeof OPS_TABS)[number];

export function opsTabFromSlug(slug?: string): OpsTab {
  return OPS_TABS.find((tab) => tab === slug?.toLowerCase()) ?? 'dashboard';
}

export const opsPath = (tab: OpsTab) => `${ROUTES.OPS}/${tab}`;
export const opsRunPath = (runId: string) => `${ROUTES.OPS}/run/${encodeURIComponent(runId)}`;
