import React, { useEffect, useState } from 'react';
import { AlertTriangle, ChevronDown, KeyRound, Loader2, RefreshCw, ServerCrash, ShieldAlert } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { setSsoDataMode } from '../../data/dataMode';
import { useLanguage } from '../../context/LanguageContext';
import { SsoDiagnosticPanel } from './SsoDiagnosticPanel';
import { BrandMark } from '../layout/BrandLogo';

/** Page of ems-simulation where the user logged in to the simulated SSO is chosen. */
const SIMULATED_SSO_UI = `${(import.meta.env.VITE_EMS_SIM_URL || '/ems').replace(/\/$/, '')}/admin/sso/ui`;

/** Renders the app only with a valid session; otherwise the login screen. */
export const LoginGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { status, session } = useAuth();
  if (status === 'disabled' || status === 'authenticated') {
    // Before the data providers mount: a signed-in user (SSO or Windows) works on real data,
    // without samples; only a session of the removed dev login keeps the samples.
    const live = !!session && session.auth_method !== 'dev';
    setSsoDataMode(live);
    return <React.Fragment key={live ? 'live' : 'sample'}>{children}</React.Fragment>;
  }
  return <LoginScreen />;
};

/** Seconds until `at`, refreshed every second. */
function useCountdown(at: number | null): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (at === null) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [at]);
  return at === null ? null : Math.max(0, Math.ceil((at - now) / 1000));
}

const Card: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
    <div className="w-full max-w-md bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm p-7 space-y-5">
      {children}
    </div>
  </div>
);

const Title: React.FC<{ icon: React.ReactNode; title: string; subtitle?: string }> = ({ icon, title, subtitle }) => (
  <div className="flex items-start gap-3">
    <div className="shrink-0 w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 flex items-center justify-center">{icon}</div>
    <div>
      <h1 className="text-base font-bold text-slate-900 dark:text-slate-100">{title}</h1>
      {subtitle && <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">{subtitle}</p>}
    </div>
  </div>
);

const ErrorDetail: React.FC<{ code: string; detail: string }> = ({ code, detail }) => (
  <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs text-slate-600 dark:text-slate-300">
    <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">{code}</span>
    <span className="mx-1">·</span>
    <span>{detail}</span>
  </div>
);

const buttonPrimary =
  'inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors';

export const LoginScreen: React.FC = () => {
  const { status, config, error, nextRetryAt, signInWithSso, recheck } = useAuth();
  const { t } = useLanguage();
  const seconds = useCountdown(nextRetryAt);

  const appName = t('nav.appTitle', 'EMS AutoOps');
  const windows = config?.mode === 'windows';
  const retryLine =
    seconds !== null ? t('auth.retryIn', 'Checking again in {{seconds}}s', { seconds: String(seconds) }) : null;

  if (status === 'checking' || status === 'signing-in') {
    return (
      <Card>
        <div className="flex flex-col items-center text-center gap-3 py-6" role="status">
          <Loader2 className="w-8 h-8 text-blue-600 animate-spin" />
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            {status === 'checking'
              ? t('auth.checking', 'Checking your session…')
              : windows
                ? t('auth.signingInWindows', 'Signing in with your Windows account…')
                : t('auth.signingInSso', 'Signing in with SSO…')}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">{appName}</p>
        </div>
      </Card>
    );
  }

  if (status === 'sso-required') {
    return (
      <Card>
        <Title
          icon={<ShieldAlert className="w-5 h-5 text-amber-700 dark:text-amber-400" />}
          title={t('auth.ssoRequiredTitle', 'Log in to SSO first')}
          subtitle={t(
            'auth.ssoRequiredText',
            'No SSO session was found on this computer. Open the SSO program and log in; this page checks again automatically.',
          )}
        />
        {config?.ems_simulated && (
          <p className="text-xs text-slate-600 dark:text-slate-300" data-testid="simulated-sso-hint">
            {t('auth.simulatedSsoHint', 'SSO is simulated by ems-simulation. Choose who is logged in at')}{' '}
            <a className="font-semibold text-blue-600 underline" href={SIMULATED_SSO_UI} target="_blank" rel="noreferrer">
              {SIMULATED_SSO_UI}
            </a>
          </p>
        )}
        {error && <ErrorDetail code={error.code} detail={error.detail} />}
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-slate-500 dark:text-slate-400" aria-live="polite">{retryLine}</span>
          <button type="button" className={buttonPrimary} onClick={() => void signInWithSso()}>
            <RefreshCw className="w-4 h-4" />
            {t('auth.retryNow', 'Retry now')}
          </button>
        </div>
        <DiagnosticToggle />
      </Card>
    );
  }

  if (status === 'unreachable') {
    return (
      <Card>
        <Title
          icon={<ServerCrash className="w-5 h-5 text-rose-500" />}
          title={t('auth.unreachableTitle', 'Login service unavailable')}
          subtitle={t('auth.unreachableText', 'procurement-api does not answer. Check that it is running; this page retries automatically.')}
        />
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-slate-500 dark:text-slate-400" aria-live="polite">{retryLine}</span>
          <button type="button" className={buttonPrimary} onClick={() => void recheck()}>
            <RefreshCw className="w-4 h-4" />
            {t('auth.retryNow', 'Retry now')}
          </button>
        </div>
      </Card>
    );
  }

  if (status === 'signed-out') {
    return (
      <Card>
        <Title
          icon={<BrandMark className="w-7 h-7 rounded-lg" />}
          title={t('auth.signedOutTitle', 'You are signed out')}
          subtitle={appName}
        />
        <button type="button" className={`${buttonPrimary} w-full`} onClick={() => void signInWithSso()}>
          <KeyRound className="w-4 h-4" />
          {windows ? t('auth.signInWindows', 'Sign in with Windows') : t('auth.signInSso', 'Sign in with SSO')}
        </button>
      </Card>
    );
  }

  // status === 'error'
  const configHint =
    error?.code === 'SSOID_SOURCE_NOT_CONFIGURED' || error?.code === 'SSOID_NOT_FOUND' || error?.code === 'SSOID_SOURCE_INVALID'
      ? t(
        'auth.ssoIdHint',
        'SSO works but the server does not know where to read the ssoId. An administrator must set PROCUREMENT_API_SSO_SSOID_SOURCE (see the SSO diagnostic).',
      )
      : windows
        ? t('auth.windowsHint', 'Sign in with your company Windows account. If the browser asks, enter it as DOMAIN\\name with your Windows password.')
        : null;
  return (
    <Card>
      <Title
        icon={<AlertTriangle className="w-5 h-5 text-rose-500" />}
        title={t('auth.errorTitle', 'Sign-in failed')}
        subtitle={configHint ?? undefined}
      />
      {error && <ErrorDetail code={error.code} detail={error.detail} />}
      <button type="button" className={`${buttonPrimary} w-full`} onClick={() => void recheck()}>
        <RefreshCw className="w-4 h-4" />
        {t('auth.retryNow', 'Retry now')}
      </button>
      {!windows && <DiagnosticToggle />}
    </Card>
  );
};

/** Collapsed SSO diagnostic under a sign-in screen (Settings is out of reach without a session). */
const DiagnosticToggle: React.FC = () => {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  return (
    <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
      >
        <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} />
        {t('ssoDiag.title', 'SSO diagnostic')}
      </button>
      {open && (
        <div className="mt-3">
          <SsoDiagnosticPanel compact />
        </div>
      )}
    </div>
  );
};
