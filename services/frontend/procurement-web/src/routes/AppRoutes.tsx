import React, { Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { ROUTES, pathForView, viewFromPath } from './config';

// Lazy-loaded Views for code splitting
const QCodeLookupView = React.lazy(() => import('../components/views/QCodeLookupView').then((m) => ({ default: m.QCodeLookupView })));
const PurchasePrepView = React.lazy(() => import('../components/views/PurchasePrepView').then((m) => ({ default: m.PurchasePrepView })));
const SuggestionsView = React.lazy(() => import('../components/views/SuggestionsView').then((m) => ({ default: m.SuggestionsView })));
const ProgressView = React.lazy(() => import('../components/views/ProgressView').then((m) => ({ default: m.ProgressView })));
const DashboardView = React.lazy(() => import('../components/views/DashboardView').then((m) => ({ default: m.DashboardView })));
const RequisitionsView = React.lazy(() => import('../components/views/RequisitionsView').then((m) => ({ default: m.RequisitionsView })));
const SettingsView = React.lazy(() => import('../components/views/SettingsView').then((m) => ({ default: m.SettingsView })));
const SetupView = React.lazy(() => import('../components/views/SetupView').then((m) => ({ default: m.SetupView })));
const PoTrackingPage = React.lazy(() => import('../components/poTracking/PoTrackingPage').then((m) => ({ default: m.PoTrackingPage })));
const OpsView = React.lazy(() => import('../components/views/ops/OpsView').then((m) => ({ default: m.OpsView })));

const ViewSkeleton: React.FC = () => (
  <div className="flex flex-col items-center justify-center min-h-[450px] space-y-3 animate-fadeIn">
    <div className="w-9 h-9 border-3 border-blue-600 border-t-transparent rounded-full animate-spin" />
    <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Loading view module...</span>
  </div>
);

/**
 * Turn a legacy hash bookmark (e.g. /#/settings?role=...) into its BrowserRouter path, query kept.
 * Called before the router reads the URL: done in an effect, the root route's <Navigate> ran
 * after it and sent every old link to the Q-Code screen.
 */
export function migrateLegacyHash(): void {
  const hash = window.location.hash;
  if (!hash.startsWith('#/')) return;
  const [hashPath, query] = hash.slice(1).split('?');
  // A known view keeps its sub-path (/settings/users); an unknown one goes to its default page.
  const view = viewFromPath(hashPath);
  const known = hashPath === '/' || hashPath.split('/')[1]?.toLowerCase() === view;
  const path = known ? hashPath : pathForView(view);
  window.history.replaceState(window.history.state, '', `${path}${query ? `?${query}` : ''}`);
}

export const AppRoutes: React.FC = () => (
  <>
    <Suspense fallback={<ViewSkeleton />}>
      <Routes>
        <Route path={ROUTES.ROOT} element={<Navigate to={ROUTES.QCODE_LOOKUP} replace />} />
        <Route path={ROUTES.QCODE_LOOKUP} element={<QCodeLookupView />} />
        <Route path={ROUTES.SUGGESTIONS} element={<SuggestionsView />} />
        <Route path={ROUTES.PURCHASE_PREP} element={<PurchasePrepView />} />
        <Route path={ROUTES.PROGRESS} element={<ProgressView />} />
        <Route path={ROUTES.PO_TRACKING} element={<PoTrackingPage />} />
        <Route path={ROUTES.DASHBOARD} element={<DashboardView />} />
        <Route path={ROUTES.REQUISITIONS} element={<RequisitionsView />} />
        <Route path={ROUTES.SETTINGS} element={<Navigate to={`${ROUTES.SETTINGS}/organisation`} replace />} />
        <Route path={`${ROUTES.SETTINGS}/:tab`} element={<SettingsView />} />
        <Route path={ROUTES.SETUP} element={<Navigate to={`${ROUTES.SETUP}/organisation`} replace />} />
        <Route path={`${ROUTES.SETUP}/:section`} element={<SetupView />} />
        <Route path={ROUTES.OPS} element={<Navigate to={`${ROUTES.OPS}/dashboard`} replace />} />
        <Route path={`${ROUTES.OPS}/:tab`} element={<OpsView />} />
        <Route path={`${ROUTES.OPS}/run/:runId`} element={<OpsView />} />
        <Route path="*" element={<Navigate to={ROUTES.QCODE_LOOKUP} replace />} />
      </Routes>
    </Suspense>
  </>
);
