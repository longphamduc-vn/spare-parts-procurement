import React, { useState } from 'react';
import { CheckCircle2, ClipboardCopy, Eye, EyeOff, Loader2, PlayCircle, XCircle } from 'lucide-react';
import { ApiError, authApi, DiagnoseReport } from '../../services/procurementApi';
import { useLanguage } from '../../context/LanguageContext';

const STEP_LABELS: Record<string, [string, string]> = {
  open_start: ['ssoDiag.stepOpenStart', 'Open the start page'],
  sso_agent: ['ssoDiag.stepAgent', 'Token from the SSO program'],
  exchange_token: ['ssoDiag.stepExchange', 'Exchange the token for a session'],
  sso_id: ['ssoDiag.stepSsoId', 'Read the ssoId'],
  ems_login: ['ssoDiag.stepEmsLogin', 'EMS login (common.login.login)'],
};

/** "0123…CDEF (32)": enough to compare two runs without showing the whole value. */
export function maskSsoId(value: string): string {
  if (value.length <= 8) return '•'.repeat(value.length);
  return `${value.slice(0, 4)}…${value.slice(-4)} (${value.length})`;
}

/** The report to paste in a support request: the ssoId is masked. */
export function shareableReport(report: DiagnoseReport): string {
  return JSON.stringify({ ...report, sso_id: report.sso_id ? maskSsoId(report.sso_id) : null }, null, 2);
}

const button =
  'inline-flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors disabled:opacity-60';

/**
 * Runs POST /auth/sso/diagnose and shows each SSO step (URL, HTTP status, cookie names).
 * Used on the sign-in error screen and in Settings. Development servers answer without a key;
 * otherwise the admin key is asked for (kept in memory only).
 */
export const SsoDiagnosticPanel: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { t } = useLanguage();
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState<DiagnoseReport | null>(null);
  const [failure, setFailure] = useState<ApiError | null>(null);
  const [needsKey, setNeedsKey] = useState(false);
  const [adminKey, setAdminKey] = useState('');
  const [showSsoId, setShowSsoId] = useState(false);
  const [copied, setCopied] = useState(false);

  const run = async () => {
    setRunning(true);
    setFailure(null);
    setCopied(false);
    try {
      setReport(await authApi.diagnose(adminKey.trim() || undefined));
      setNeedsKey(false);
    } catch (err) {
      const e = err instanceof ApiError ? err : new ApiError(0, 'ERROR', String(err));
      if (e.status === 403 || e.status === 401) setNeedsKey(true);
      setFailure(e);
      setReport(null);
    } finally {
      setRunning(false);
    }
  };

  const copy = async () => {
    if (!report) return;
    try {
      await navigator.clipboard.writeText(shareableReport(report));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className={`space-y-3 ${compact ? 'text-left' : ''}`}>
      {!compact && (
        <p className="text-xs text-slate-600 dark:text-slate-400">
          {t(
            'ssoDiag.intro',
            'Runs the SSO sign-in steps on the server and shows what each one got: URL, HTTP status and cookie names (never their values).',
          )}
        </p>
      )}

      <div className="flex flex-wrap items-end gap-2">
        {needsKey && (
          <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            {t('ssoDiag.adminKey', 'Admin key')}
            <input
              type="password"
              value={adminKey}
              onChange={(e) => setAdminKey(e.target.value)}
              autoComplete="off"
              className="mt-1 block w-56 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
          </label>
        )}
        <button
          type="button"
          onClick={() => void run()}
          disabled={running}
          className={`${button} bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600 text-white`}
        >
          {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <PlayCircle className="w-4 h-4" />}
          {running ? t('ssoDiag.running', 'Running…') : t('ssoDiag.run', 'Run SSO diagnostic')}
        </button>
        {report && (
          <button
            type="button"
            onClick={() => void copy()}
            className={`${button} border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800`}
          >
            <ClipboardCopy className="w-4 h-4" />
            {copied ? t('ssoDiag.copied', 'Copied') : t('ssoDiag.copy', 'Copy report')}
          </button>
        )}
      </div>

      {failure && (
        <div role="alert" className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
          <span className="font-mono font-semibold">{failure.code}</span> · {failure.detail}
          {needsKey && <div className="mt-1">{t('ssoDiag.keyHint', 'Outside development the diagnostic needs the admin key.')}</div>}
        </div>
      )}

      {report && (
        <div className="space-y-2">
          <div
            data-testid="sso-diag-summary"
            className={`flex items-start gap-2 rounded-lg px-3 py-2 text-xs border ${
              report.ok
                ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                : 'border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300'
            }`}
          >
            {report.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <XCircle className="w-4 h-4 shrink-0" />}
            <div className="min-w-0">
              <div className="font-semibold">
                {report.ok ? t('ssoDiag.ok', 'SSO sign-in works') : t('ssoDiag.failed', 'SSO sign-in fails')}
                {report.code && <span className="font-mono ml-2">{report.code}</span>}
              </div>
              {report.detail && <div className="mt-0.5 break-words">{report.detail}</div>}
            </div>
          </div>

          <dl className="grid grid-cols-[auto,1fr] gap-x-3 gap-y-1 text-[11px] text-slate-600 dark:text-slate-400">
            <dt className="font-semibold">{t('ssoDiag.startUrl', 'Start page')}</dt>
            <dd className="font-mono break-all">{report.start_url}</dd>
            <dt className="font-semibold">{t('ssoDiag.source', 'ssoId source')}</dt>
            <dd className="font-mono break-all">{report.ssoid_source || '—'}</dd>
            <dt className="font-semibold">{t('ssoDiag.agent', 'SSO program')}</dt>
            <dd className="font-mono break-all">{report.sso_agent_url}</dd>
            <dt className="font-semibold">{t('ssoDiag.agentRequest', 'Asked for')}</dt>
            <dd className="font-mono break-all">
              {report.agent_request} · Origin {report.agent_origin}
            </dd>
            {report.sso_id && (
              <>
                <dt className="font-semibold">ssoId</dt>
                <dd className="font-mono break-all flex items-center gap-2">
                  <span data-testid="sso-diag-ssoid">{showSsoId ? report.sso_id : maskSsoId(report.sso_id)}</span>
                  <button
                    type="button"
                    onClick={() => setShowSsoId((v) => !v)}
                    aria-label={showSsoId ? t('ssoDiag.hide', 'Hide') : t('ssoDiag.show', 'Show')}
                    className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 dark:text-slate-400"
                  >
                    {showSsoId ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </dd>
              </>
            )}
          </dl>

          <ol className="space-y-1.5">
            {report.steps.map((s, i) => {
              const [key, fallback] = STEP_LABELS[s.step] ?? ['', s.step];
              return (
                <li
                  key={`${s.step}-${i}`}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300"
                >
                  <div className="flex items-center gap-2">
                    {s.ok ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" aria-label="ok" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" aria-label="failed" />
                    )}
                    <span className="font-semibold text-slate-800 dark:text-slate-100">
                      {i + 1}. {key ? t(key, fallback) : fallback}
                    </span>
                    {s.status_code !== null && <span className="font-mono text-slate-500 dark:text-slate-400">HTTP {s.status_code}</span>}
                  </div>
                  {s.detail && <div className="mt-0.5 ml-5 break-words">{s.detail}</div>}
                  {s.url && <div className="mt-0.5 ml-5 font-mono break-all text-slate-500 dark:text-slate-400">{s.url}</div>}
                  {s.cookie_names.length > 0 && (
                    <div className="mt-0.5 ml-5">
                      <span className="text-slate-500 dark:text-slate-400">{t('ssoDiag.cookies', 'Cookies')}: </span>
                      <span className="font-mono">{s.cookie_names.join(', ')}</span>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </div>
  );
};
