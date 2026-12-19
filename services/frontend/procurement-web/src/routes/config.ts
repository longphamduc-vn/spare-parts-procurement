import type { NavView } from '../types/navigation';


export const ROUTES = {
  ROOT: '/',
  QCODE_LOOKUP: '/qcode-lookup',
  SUGGESTIONS: '/suggestions',
  PURCHASE_PREP: '/purchase-prep',
  PROGRESS: '/progress',
  /** Old address of Progress › EMS PO lines. */
  PO_TRACKING: '/po-tracking',
  DASHBOARD: '/dashboard',
  REQUISITIONS: '/requisitions',
  SETTINGS: '/settings',
  SETUP: '/setup',
  OPS: '/ops',
} as const;

export const VIEW_PATHS: Record<NavView, string> = {
  'qcode-lookup': ROUTES.QCODE_LOOKUP,
  suggestions: ROUTES.SUGGESTIONS,
  'purchase-prep': ROUTES.PURCHASE_PREP,
  progress: ROUTES.PROGRESS,
  dashboard: ROUTES.DASHBOARD,
  requisitions: ROUTES.REQUISITIONS,
  setup: `${ROUTES.SETUP}/organisation`,
  ops: `${ROUTES.OPS}/dashboard`,
};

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
    'setup',
    'ops',
  ];
  return valid.includes(seg as NavView) ? (seg as NavView) : 'qcode-lookup';
}

/** Sections of the new Settings, in tab order: master data, purchasing, system. */
export const SETUP_SECTIONS = ['organisation', 'people', 'processes', 'equipment', 'models', 'contacts', 'sg-targets', 'policy', 'users', 'ems-sync'] as const;
export type SetupSection = (typeof SETUP_SECTIONS)[number];

export function setupSectionFromSlug(slug?: string): SetupSection | undefined {
  return SETUP_SECTIONS.find((section) => section === slug?.toLowerCase());
}

export const setupPath = (section: SetupSection) => `${ROUTES.SETUP}/${section}`;

/** Tabs of the removed old Settings (/settings/<slug>) and where each lives now, for saved links. */
const SETUP_PATH_OF_OLD_SLUG: Record<string, string> = {
  equipment: setupPath('equipment'),
  personnel: setupPath('people'),
  reasons: setupPath('policy'),
  alerts: `${setupPath('policy')}?part=alerts`,
  sg: setupPath('sg-targets'),
  sourcing: setupPath('contacts'),
  users: setupPath('users'),
};

/** Where a link to an old Settings tab goes now; a tab with no new home (Items, SSO) goes to Organisation. */
export function setupPathForOldSettings(slug?: string): string {
  return SETUP_PATH_OF_OLD_SLUG[slug?.toLowerCase() ?? ''] ?? setupPath('organisation');
}

/** Tabs of the Operations area (super admins); `run` is the run inspector. */
export const OPS_TABS = ['dashboard', 'runs', 'run', 'workflows', 'connectors', 'database'] as const;
export type OpsTab = (typeof OPS_TABS)[number];

export function opsTabFromSlug(slug?: string): OpsTab {
  return OPS_TABS.find((tab) => tab === slug?.toLowerCase()) ?? 'dashboard';
}

export const opsPath = (tab: OpsTab) => `${ROUTES.OPS}/${tab}`;
export const opsRunPath = (runId: string) => `${ROUTES.OPS}/run/${encodeURIComponent(runId)}`;
