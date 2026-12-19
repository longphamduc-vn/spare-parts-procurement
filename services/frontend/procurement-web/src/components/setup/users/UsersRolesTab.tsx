import React, { useCallback, useEffect, useState } from 'react';
import { usePermissions } from '../../../hooks/usePermissions';
import { Crown, Loader2, RefreshCw, RotateCcw, UserPlus } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useMasterData } from '../../../context/MasterDataContext';
import { useProcurement } from '../../../context/ProcurementContext';
import { ApiError, AppRole, PositionChange, RoleChange, UserList, UserRoleEntry, usersApi } from '../../../services/procurementApi';
import { roleLabel } from '../../../utils/permissions';
import { LoginHistory } from './LoginHistory';
import { isProcessError, personnelErrorText } from '../../../utils/personnelImport';
import type { TeamConfig } from '../../../types';
import type { PartConfig } from '../../../types/masterData';

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : '—');
const selectCls = 'px-1.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px] max-w-[9rem]';

/** Processes a user can be placed on: their part's, else their team's, else every active one. */
const processChoices = (u: UserRoleEntry, parts: readonly PartConfig[], teams: readonly TeamConfig[], active: readonly string[]): string[] => {
  const ofPart = parts.find((p) => p.code === u.part)?.processes ?? [];
  const ofTeam = teams.find((tm) => tm.name === u.team)?.assignedProcesses ?? [];
  const allowed = ofPart.length ? ofPart : ofTeam;
  const list = allowed.length ? active.filter((c) => allowed.includes(c)) : [...active];
  // The stored process stays visible even when it no longer fits.
  return u.process && !list.includes(u.process) ? [u.process, ...list] : list;
};

/**
 * Settings > System > Users & roles (ADMIN only). Roles live in procurement-api:
 * super admins are fixed by PROCUREMENT_API_SUPER_ADMINS and alone grant or remove ADMIN.
 * Positions (team, part, process): ADMIN for everyone, the LEC for their department.
 */
export const UsersRolesTab: React.FC = () => {
  const { session, getToken, refreshSession } = useAuth();
  const { t } = useLanguage();
  const [data, setData] = useState<UserList | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [newSsoId, setNewSsoId] = useState('');
  const [newRole, setNewRole] = useState<AppRole>('LEC');
  const [history, setHistory] = useState<RoleChange[] | null>(null);
  const loadHistory = async () => {
    const token = getToken();
    if (!token) return;
    try {
      setHistory((await usersApi.history(token)).changes);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'ERROR', String(err)));
    }
  };

  const isSuper = !!session?.is_super_admin;
  const isAdmin = usePermissions().grantRoles;
  const { teamsList } = useProcurement();
  const { parts, processes } = useMasterData();
  const activeCodes = processes.filter((p) => p.active).map((p) => p.code);
  const processName = (code: string) => processes.find((p) => p.code === code)?.name || code;
  const me = session?.user.sso_id.toLowerCase() ?? '';

  const load = useCallback(async () => {
    const token = getToken();
    if (!token) return;
    setLoading(true);
    try {
      setData(await usersApi.list(token));
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'ERROR', String(err)));
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  useEffect(() => {
    void load();
  }, [load]);

  const apply = async (ssoId: string, role: AppRole | null) => {
    const token = getToken();
    if (!token) return;
    setBusy(ssoId);
    setNotice(null);
    try {
      const res = role ? await usersApi.grant(token, ssoId, role) : await usersApi.reset(token, ssoId);
      setError(null);
      setNotice(t('users.saved', '{{user}}: {{role}}', { user: res.sso_id, role: roleLabel(res.role) }));
      if (res.sso_id === me) await refreshSession();
      await load();
      return true;
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'ERROR', String(err)));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const place = async (ssoId: string, change: PositionChange) => {
    const token = getToken();
    if (!token) return;
    setBusy(ssoId);
    setNotice(null);
    try {
      await usersApi.setPosition(token, ssoId, change);
      setError(null);
      setNotice(t('users.placed', '{{user}}: position saved', { user: ssoId }));
      if (ssoId === me) await refreshSession();
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'ERROR', String(err)));
    } finally {
      setBusy(null);
    }
  };

  /** Only ADMIN grants roles; ADMIN by a super admin only; super admins are fixed. */
  const leadText = (value: string) => (value === 'true' ? t('users.leadOn') : t('users.leadOff'));
  const locked = (u: UserRoleEntry) => !isAdmin || u.is_super_admin || (!isSuper && u.role === 'ADMIN');
  const roleOptions = (data?.roles ?? []).filter((r) => isSuper || r !== 'ADMIN');

  return (
    <section className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">{t('users.title', 'Users & roles')}</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 max-w-2xl">
            {t(
              'users.intro',
              'Roles are kept by procurement-api and apply at the next page check, without signing in again. Users without a granted role have the default role. Only a super admin grants or removes ADMIN.',
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
          {t('common.reload')}
        </button>
      </div>

      {/* Grant a role by login name: also for someone who has not signed in yet */}
      {isAdmin && (
      <form
        className="flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-surface dark:bg-slate-900 p-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const name = newSsoId.trim();
          if (name && (await apply(name, newRole))) setNewSsoId('');
        }}
      >
        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
          {t('users.loginName', 'Login name (Let\'s ID)')}
          <input
            value={newSsoId}
            onChange={(e) => setNewSsoId(e.target.value)}
            placeholder="nguyenvana01"
            className="mt-1 block w-56 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
          />
        </label>
        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
          {t('users.role', 'Role')}
          <select
            value={newRole}
            onChange={(e) => setNewRole(e.target.value as AppRole)}
            className="mt-1 block px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
          >
            {roleOptions.map((r) => (
              <option key={r} value={r}>
                {roleLabel(r)}
              </option>
            ))}
          </select>
        </label>
        <button
          type="submit"
          disabled={!newSsoId.trim() || busy !== null}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold"
        >
          <UserPlus className="w-3.5 h-3.5" />
          {t('users.grant', 'Grant role')}
        </button>
      </form>
      )}

      {error && (
        <div role="alert" className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
          {isProcessError(error) ? (
            personnelErrorText(error, t)
          ) : (
            <>
              <span className="font-mono font-semibold">{error.code}</span> · {error.detail}
            </>
          )}
        </div>
      )}
      {notice && (
        <div role="status" className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {data && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400">
              <tr className="text-left">
                <th className="px-3 py-2 font-semibold">{t('users.user', 'User')}</th>
                <th className="px-3 py-2 font-semibold">{t('users.role', 'Role')}</th>
                <th className="px-3 py-2 font-semibold">{t('users.position', 'Team · part · process')}</th>
                <th className="px-3 py-2 font-semibold">{t('users.grantedBy', 'Granted by')}</th>
                <th className="px-3 py-2 font-semibold">{t('users.lastLogin', 'Last sign-in')}</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.users.map((u) => (
                <tr key={u.sso_id} data-testid={`user-row-${u.sso_id}`} className="text-slate-700 dark:text-slate-200">
                  <td className="px-3 py-2">
                    <div className="font-semibold flex items-center gap-1">
                      {u.employee_name || u.sso_id}
                      {u.is_super_admin && (
                        <span title={t('users.superAdmin', 'Super admin')}>
                          <Crown className="w-3 h-3 text-amber-700 dark:text-amber-400" aria-label={t('users.superAdmin', 'Super admin')} />
                        </span>
                      )}
                      {u.is_lead && <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold text-slate-600 dark:text-slate-300">{t('users.lead')}</span>}
                      {u.sso_id === me && <span className="text-[10px] text-slate-500 dark:text-slate-400">({t('users.you', 'you')})</span>}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-mono">{u.sso_id}</span>
                      {u.employee_number && <span> · {u.employee_number}</span>}
                      {u.department_name && <span> · {u.department_name}</span>}
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    {locked(u) ? (
                      <span className="font-bold text-blue-600 dark:text-blue-400">{roleLabel(u.role)}</span>
                    ) : (
                      <select
                        aria-label={t('users.roleOf', 'Role of {{user}}', { user: u.sso_id })}
                        value={u.role}
                        disabled={busy !== null}
                        onChange={(e) => void apply(u.sso_id, e.target.value as AppRole)}
                        className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold"
                      >
                        {roleOptions.map((r) => (
                          <option key={r} value={r}>
                            {roleLabel(r)}
                          </option>
                        ))}
                      </select>
                    )}
                    {!u.granted && !u.is_super_admin && (
                      <span className="ml-2 text-[10px] text-slate-500 dark:text-slate-400">{t('users.default', 'default')}</span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {u.is_super_admin ? (
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">—</span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        <select
                          aria-label={t('users.teamOf', 'Team of {{user}}', { user: u.sso_id })}
                          value={u.team ?? ''}
                          disabled={busy !== null}
                          onChange={(e) => void place(u.sso_id, { team: e.target.value, part: '' })}
                          className={selectCls}
                        >
                          <option value="">{t('users.noTeam', '— team —')}</option>
                          {teamsList.filter((tm) => tm.active || tm.name === u.team).map((tm) => (
                            <option key={tm.id} value={tm.name}>
                              {tm.name}
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label={t('users.partOf', 'Part of {{user}}', { user: u.sso_id })}
                          value={u.part ?? ''}
                          disabled={busy !== null || !u.team}
                          onChange={(e) => void place(u.sso_id, { part: e.target.value })}
                          className={selectCls}
                        >
                          <option value="">{t('users.wholeTeam', 'Whole team')}</option>
                          {parts
                            .filter((p) => p.team === teamsList.find((tm) => tm.name === u.team)?.id || p.code === u.part)
                            .map((p) => (
                              <option key={p.code} value={p.code}>
                                {p.name || p.code}
                              </option>
                            ))}
                        </select>
                        <select
                          aria-label={t('users.processOf', 'Process of {{user}}', { user: u.sso_id })}
                          value={u.process ?? ''}
                          disabled={busy !== null}
                          onChange={(e) => void place(u.sso_id, { process: e.target.value })}
                          className={selectCls}
                        >
                          <option value="">{t('users.noProcess', '— process —')}</option>
                          {processChoices(u, parts, teamsList, activeCodes).map((code) => (
                            <option key={code} value={code}>
                              {processName(code)}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    {u.dept_code && <div className="text-[10px] text-slate-500 mt-0.5 dark:text-slate-400">{u.dept_code}</div>}
                  </td>
                  <td className="px-3 py-2 text-[11px] text-slate-500 dark:text-slate-400">
                    {u.is_super_admin
                      ? 'PROCUREMENT_API_SUPER_ADMINS'
                      : u.role_granted_by
                        ? `${u.role_granted_by} · ${fmt(u.role_granted_at)}`
                        : '—'}
                  </td>
                  <td className="px-3 py-2 text-[11px] text-slate-500 dark:text-slate-400">{fmt(u.last_login_at)}</td>
                  <td className="px-3 py-2 text-right">
                    {u.granted && !locked(u) && (
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => void apply(u.sso_id, null)}
                        title={t('users.reset', 'Back to the default role')}
                        aria-label={t('users.resetOf', 'Reset role of {{user}}', { user: u.sso_id })}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-slate-100 dark:hover:bg-slate-800 dark:text-slate-400"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {isAdmin && (
        <details
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-surface dark:bg-slate-900 p-3 text-xs"
          onToggle={(e) => (e.currentTarget as HTMLDetailsElement).open && void loadHistory()}
        >
          <summary className="cursor-pointer font-semibold text-slate-700 dark:text-slate-200">
            {t('users.history', 'Role changes')}
          </summary>
          {history && history.length === 0 && <p className="mt-2 text-slate-500 dark:text-slate-400">{t('users.noHistory', 'No change yet.')}</p>}
          {history && history.length > 0 && (
            <table className="mt-2 w-full" data-testid="role-history">
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {history.map((c, i) => (
                  <tr key={`${c.changed_at}-${i}`} className="text-slate-600 dark:text-slate-300">
                    <td className="py-1 pr-3 whitespace-nowrap">{fmt(c.changed_at)}</td>
                    <td className="py-1 pr-3 font-mono">{c.employee_no}</td>
                    <td className="py-1 pr-3">
                      {c.field === 'is_lead' ? (
                        <>
                          {t('users.lead')}: {leadText(c.old_value)} → <b>{leadText(c.new_value)}</b>
                        </>
                      ) : (
                        <>
                          {c.old_value ? roleLabel(c.old_value) : '—'} → <b>{roleLabel(c.new_value)}</b>
                        </>
                      )}
                    </td>
                    <td className="py-1 text-slate-500 dark:text-slate-400">{c.changed_by}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </details>
      )}
      {isAdmin && <LoginHistory />}
    </section>
  );
};
