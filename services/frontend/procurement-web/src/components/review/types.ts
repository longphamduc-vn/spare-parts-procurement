export type ReviewCategory = 'FEATURE' | 'BUG' | 'UX' | 'GUIDE';
export type ReviewStatus = 'TODO' | 'IN_PROGRESS' | 'READY' | 'APPROVED';
export type WidgetMode = 'review' | 'guide';

export interface ReviewItem {
  id: string;
  route: string;
  title: string;
  comment: string;
  category: ReviewCategory;
  status: ReviewStatus;
  /** CSS selector of the pinned DOM element (optional). */
  selector?: string;
  /** Optional CSS selector to click before spotlighting (e.g. switch sub-tab or mode). */
  clickSelector?: string;
  /** Short readable label of the pinned element. */
  elementLabel?: string;
  author: string;
  role: string;
  createdAt: string;
  updatedAt: string;
  /** Order in Release Guide walkthrough. */
  order?: number;
  /** Feature group heading for structured walkthrough navigation. */
  group?: string;
}

export const CATEGORY_META: Record<ReviewCategory, { label: string; color: string }> = {
  FEATURE: { label: 'Feature', color: 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300' },
  BUG: { label: 'Bug', color: 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300' },
  UX: { label: 'UX / UI', color: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300' },
  GUIDE: { label: 'Guide', color: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' },
};

export const STATUS_META: Record<ReviewStatus, { label: string; short: string; color: string }> = {
  TODO: { label: 'Todo', short: 'Todo', color: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300' },
  IN_PROGRESS: { label: 'In Progress', short: 'WIP', color: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300' },
  READY: { label: 'Ready for Review', short: 'Ready', color: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300' },
  APPROVED: { label: 'Approved', short: 'Approved', color: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' },
};

export const ROUTE_LABELS: Record<string, string> = {
  '/qcode-lookup': 'Q-Code Part Lookup',
  '/suggestions': 'Purchase Suggestions',
  '/purchase-prep': 'Purchase Registration',
  '/progress': 'Progress Tracking',
  '/dashboard': 'Procurement Dashboard',
  '/requisitions': 'Requisitions',
  '/setup/organisation': 'Settings › Organisation',
  '/setup/processes': 'Settings › Processes',
  '/setup/equipment': 'Settings › EM No',
  '/setup/people': 'Settings › People',
  '/setup/contacts': 'Settings › Contacts',
  '/setup/sg-targets': 'Settings › SG targets',
  '/setup/policy': 'Settings › Policy',
  '/setup/users': 'Settings › Users & roles',
  '/setup/ems-sync': 'Settings › EMS sync',
};

export function routeLabel(route: string): string {
  return ROUTE_LABELS[route] ?? route;
}
