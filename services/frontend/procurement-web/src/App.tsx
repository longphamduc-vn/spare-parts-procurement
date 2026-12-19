import React, { Suspense } from 'react';
import { BrowserRouter } from 'react-router-dom';
import { ThemeProvider } from './context/ThemeContext';
import { LanguageProvider, useLanguage } from './context/LanguageContext';
import { AuthProvider } from './context/AuthContext';
import { LoginGate } from './components/auth/LoginGate';
import { ServerConfigLoader } from './components/auth/ServerConfigLoader';
import { ProcurementProvider, useProcurement } from './context/ProcurementContext';
import { ReplenishmentProvider } from './context/ReplenishmentContext';
import { MasterDataProvider } from './context/MasterDataContext';
import { ToastProvider } from './components/common/Toast';
import { ConfirmProvider } from './components/common/Confirm';
import { Sidebar } from './components/layout/Sidebar';
import { Header } from './components/layout/Header';
import { AppRoutes, migrateLegacyHash } from './routes/AppRoutes';
import { SaveErrorBanner } from './components/layout/SaveErrorBanner';

const ReviewWidget = React.lazy(() =>
  import('./components/review/ReviewWidget').then((m) => ({ default: m.ReviewWidget })),
);

const AppShell: React.FC = () => {
  const { isSidebarCollapsed } = useProcurement();
  const { t } = useLanguage();

  return (
    <div className="min-h-screen bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-200 font-sans transition-colors duration-200 flex">
      {/* Enterprise Clean Sidebar */}
      <Sidebar />

      {/* Main Content Area */}
      <div
        className={`flex-1 flex flex-col min-w-0 transition-all duration-300 ease-in-out ${
          isSidebarCollapsed ? 'pl-20' : 'pl-64'
        }`}
      >
        {/* Top Header */}
        <Header />

        {/* Page Content */}
        <main className="flex-1 p-5 sm:p-6 lg:p-8 pb-20 max-w-[1750px] w-full mx-auto animate-fadeIn">
          <SaveErrorBanner />
          <AppRoutes />
        </main>

        {/* Clean Minimalist Footer */}
        <footer className="border-t border-slate-200 dark:border-slate-800 bg-surface/70 dark:bg-slate-900/70 backdrop-blur-sm py-3 px-6 sm:pr-48 text-xs text-slate-500 dark:text-slate-400 flex flex-col sm:flex-row items-center justify-between gap-2 transition-colors mt-auto">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-700 dark:text-slate-300">{t('footer.appName', 'Procurement Operations')}</span>
            <span>—</span>
            <span>{t('footer.tagline', 'Batch Q-Code Verification & Interlock Engine')}</span>
          </div>
          <div className="flex items-center gap-3 text-[11px]">
            <span className="text-emerald-700 dark:text-emerald-400 font-medium">
              {t('footer.offlineBundle', '100% Offline Static Bundle')}
            </span>
          </div>
        </footer>
      </div>

      {/* Floating Feature Review & Release Walkthrough Widget */}
      <Suspense fallback={null}>
        <ReviewWidget />
      </Suspense>
    </div>
  );
};

export function App() {
  // Login is required unless switched off for tests (VITE_AUTH_DISABLED=true).
  const authDisabled = import.meta.env.VITE_AUTH_DISABLED === 'true';
  migrateLegacyHash();
  return (
    <BrowserRouter>
      <ThemeProvider>
        <LanguageProvider>
          <AuthProvider disabled={authDisabled}>
            <LoginGate>
              <ServerConfigLoader />
              <ProcurementProvider>
                <MasterDataProvider>
                  <ReplenishmentProvider>
                    <ToastProvider>
                      <ConfirmProvider>
                        <AppShell />
                      </ConfirmProvider>
                    </ToastProvider>
                  </ReplenishmentProvider>
                </MasterDataProvider>
              </ProcurementProvider>
            </LoginGate>
          </AuthProvider>
        </LanguageProvider>
      </ThemeProvider>
    </BrowserRouter>
  );
}

export default App;
