import type { NavView } from '../types/navigation';
import type { Perspective } from '../components/requisitions/requisitionList';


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
  EBOM: '/ebom',
} as const;

export const VIEW_PATHS: Record<NavView, string> = {
  'qcode-lookup': ROUTES.QCODE_LOOKUP,
  suggestions: `${ROUTES.SUGGESTIONS}/to-buy`,
  'purchase-prep': ROUTES.PURCHASE_PREP,
  progress: ROUTES.PROGRESS,
  dashboard: ROUTES.DASHBOARD,
  requisitions: ROUTES.REQUISITIONS,
  setup: `${ROUTES.SETUP}/organisation`,
  ops: `${ROUTES.OPS}/dashboard`,
  ebom: `${ROUTES.EBOM}/register`,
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
    'ebom',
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

/** Tabs of Purchase Suggestions (/suggestions/<tab>). */
export const SUGGESTIONS_TABS = ['to-buy', 'rules', 'substitute-groups'] as const;
export type SuggestionsTab = (typeof SUGGESTIONS_TABS)[number];

export function suggestionsTabFromSlug(slug?: string): SuggestionsTab | undefined {
  return SUGGESTIONS_TABS.find((tab) => tab === slug?.toLowerCase());
}

export const suggestionsPath = (tab: SuggestionsTab) => `${ROUTES.SUGGESTIONS}/${tab}`;

/** Tabs/perspectives of Requisitions (/requisitions/<tab>). */
export const REQUISITIONS_TABS = [
  'my-process',
  'pre-check',
  'appraisal-prep',
  'leader-review',
  'monthly',
  'po-request',
  'all',
] as const;
export type RequisitionsTab = (typeof REQUISITIONS_TABS)[number];

export const REQUISITIONS_TAB_TO_PERSPECTIVE: Record<RequisitionsTab, Perspective> = {
  'my-process': 'MY_PROCESS',
  'pre-check': 'LEC_WORKBENCH',
  'appraisal-prep': 'APPRAISAL_PREP',
  'leader-review': 'LEADER_SESSION',
  monthly: 'APPRAISAL',
  'po-request': 'PO_REQUEST',
  all: 'ALL',
};

export const PERSPECTIVE_TO_REQUISITIONS_TAB: Record<Perspective, RequisitionsTab> = {
  MY_PROCESS: 'my-process',
  LEC_WORKBENCH: 'pre-check',
  APPRAISAL_PREP: 'appraisal-prep',
  LEADER_SESSION: 'leader-review',
  APPRAISAL: 'monthly',
  PO_REQUEST: 'po-request',
  ALL: 'all',
};

export function requisitionsTabFromSlug(slug?: string): RequisitionsTab | undefined {
  return REQUISITIONS_TABS.find((tab) => tab === slug?.toLowerCase());
}

export const requisitionsPath = (tab: RequisitionsTab) => `${ROUTES.REQUISITIONS}/${tab}`;

/** Tabs of the EBOM (/ebom/<tab>); queue and wrong use are shown as coming. */
export const EBOM_TABS = ['register', 'parts', 'progress', 'queue', 'wrong-use'] as const;
export type EbomTab = (typeof EBOM_TABS)[number];

export function ebomTabFromSlug(slug?: string): EbomTab | undefined {
  return EBOM_TABS.find((tab) => tab === slug?.toLowerCase());
}

/** An EBOM tab; `process` and `target` (Register opened on a machine) go in the query. */
export function ebomPath(tab: EbomTab, params: { process?: string; target?: string } = {}): string {
  const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]).toString();
  return `${ROUTES.EBOM}/${tab}${query ? `?${query}` : ''}`;
}
