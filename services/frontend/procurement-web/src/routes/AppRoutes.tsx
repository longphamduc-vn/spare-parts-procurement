import React, { Suspense } from 'react';
import { Navigate, Route, Routes, useParams } from 'react-router-dom';
import { ROUTES, pathForView, setupPathForOldSettings, viewFromPath } from './config';
import { useLanguage } from '../context/LanguageContext';

// Lazy-loaded Views for code splitting
const QCodeLookupView = React.lazy(() => import('../components/views/QCodeLookupView').then((m) => ({ default: m.QCodeLookupView })));
const PurchasePrepView = React.lazy(() => import('../components/views/PurchasePrepView').then((m) => ({ default: m.PurchasePrepView })));
const SuggestionsView = React.lazy(() => import('../components/views/SuggestionsView').then((m) => ({ default: m.SuggestionsView })));
const ProgressView = React.lazy(() => import('../components/views/ProgressView').then((m) => ({ default: m.ProgressView })));
const DashboardView = React.lazy(() => import('../components/views/DashboardView').then((m) => ({ default: m.DashboardView })));
const RequisitionsView = React.lazy(() => import('../components/views/RequisitionsView').then((m) => ({ default: m.RequisitionsView })));
const SetupView = React.lazy(() => import('../components/views/SetupView').then((m) => ({ default: m.SetupView })));
const OpsView = React.lazy(() => import('../components/views/ops/OpsView').then((m) => ({ default: m.OpsView })));
const EbomView = React.lazy(() => import('../components/views/EbomView').then((m) => ({ default: m.EbomView })));

/** A saved link to the removed old Settings: the section its tab moved to. */
const OldSettings: React.FC = () => <Navigate to={setupPathForOldSettings(useParams<{ tab?: string }>().tab)} replace />;

const ViewSkeleton: React.FC = () => {
  const { t } = useLanguage();
  return (
    <div className="flex flex-col items-center justify-center min-h-[450px] space-y-3 animate-fadeIn">
      <div className="w-9 h-9 border-3 border-blue-600 border-t-transparent rounded-full animate-spin" />
      <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">{t('common.loadingView')}</span>
    </div>
  );
};

/**
 * Turn a legacy hash bookmark (e.g. /#/settings?role=...) into its BrowserRouter path, query kept.
 * Called before the router reads the URL: done in an effect, the root route's <Navigate> ran
 * after it and sent every old link to the Q-Code screen.
 */
export function migrateLegacyHash(): void {
  const hash = window.location.hash;
  if (!hash.startsWith('#/')) return;
  const [hashPath, query] = hash.slice(1).split('?');
  // A known view keeps its sub-path (/setup/users), and so does an old Settings link (its route
  // redirects it); an unknown one goes to its default page.
  const view = viewFromPath(hashPath);
  const first = hashPath.split('/')[1]?.toLowerCase();
  const known = hashPath === '/' || first === view || `/${first}` === ROUTES.SETTINGS;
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
        <Route path={`${ROUTES.SUGGESTIONS}/:tab`} element={<SuggestionsView />} />
        <Route path={ROUTES.PURCHASE_PREP} element={<PurchasePrepView />} />
        <Route path={ROUTES.PROGRESS} element={<ProgressView />} />
        <Route path={`${ROUTES.PROGRESS}/:tab`} element={<ProgressView />} />
        <Route path={ROUTES.PO_TRACKING} element={<Navigate to={`${ROUTES.PROGRESS}/po-lines`} replace />} />
        <Route path={ROUTES.DASHBOARD} element={<DashboardView />} />
        <Route path={ROUTES.REQUISITIONS} element={<RequisitionsView />} />
        <Route path={`${ROUTES.REQUISITIONS}/:tab`} element={<RequisitionsView />} />
        <Route path={ROUTES.SETTINGS} element={<OldSettings />} />
        <Route path={`${ROUTES.SETTINGS}/:tab`} element={<OldSettings />} />
        <Route path={ROUTES.SETUP} element={<Navigate to={`${ROUTES.SETUP}/organisation`} replace />} />
        <Route path={`${ROUTES.SETUP}/:section`} element={<SetupView />} />
        <Route path={ROUTES.OPS} element={<Navigate to={`${ROUTES.OPS}/dashboard`} replace />} />
        <Route path={`${ROUTES.OPS}/:tab`} element={<OpsView />} />
        <Route path={`${ROUTES.OPS}/run/:runId`} element={<OpsView />} />
        <Route path={ROUTES.EBOM} element={<Navigate to={`${ROUTES.EBOM}/register`} replace />} />
        <Route path={`${ROUTES.EBOM}/:tab`} element={<EbomView />} />
        <Route path="*" element={<Navigate to={ROUTES.QCODE_LOOKUP} replace />} />
      </Routes>
    </Suspense>
  </>
);
