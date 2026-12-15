import React, { useState } from 'react';
import {
  CheckCircle2, CloudDownload, CloudUpload, Crown, Download, Edit2, FileSpreadsheet, Loader2, Plus,
  RefreshCw, Search, Server, Shield, Trash2, Users,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { usePermissions } from '../../../hooks/usePermissions';
import { useLanguage } from '../../../context/LanguageContext';
import { useProcurement } from '../../../context/ProcurementContext';
import { ApiError, AppRole, personnelApi, usersApi } from '../../../services/procurementApi';
import type { PersonnelMember, ProcessType } from '../../../types';
import { EmsEmployeeSearchModal } from './EmsEmployeeSearchModal';
import { PeopleGrid } from './PeopleGrid';
import { OrgLinkPanel } from './OrgLinkPanel';
import { CodeTags, ViewSwitch, useMasterView } from './masterUi';
import { PERSONNEL_ROLE_ORDER, ROLE_ORDER, personnelRoleLabel, roleLabel } from '../../../utils/permissions';
import { processesOf } from '../../../utils/personnelImport';

interface PersonnelTabProps {
  personnelList: PersonnelMember[];
  filteredPersonnel: PersonnelMember[];
  personnelRoleFilter: string;
  setPersonnelRoleFilter: (role: string) => void;
  personnelProcessFilter: string;
  setPersonnelProcessFilter: (proc: string) => void;
  personnelSearch: string;
  setPersonnelSearch: (q: string) => void;
  allProcesses: ProcessType[];
  onOpenAdd: () => void;
  onOpenEdit: (person: PersonnelMember) => void;
  onDelete: (id: string, name: string) => void;
  onOpenExcelImport: () => void;
  onExportCsv: () => void;
}

const APP_ROLES: AppRole[] = ['ADMIN', ...ROLE_ORDER.filter((r) => r !== 'ADMIN')];
const DEFAULT_ROLE = '';

const btn = 'flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl border transition-colors disabled:opacity-60';
const select =
  'w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200 outline-none font-semibold';

const isPartLeaderOf = (person: PersonnelMember) =>
  person.role === 'LEADER' && (
    (person.title && person.title.toLowerCase().includes('part')) ||
    (person.notes && person.notes.toLowerCase().includes('part leader')) ||
    ['VH900003'].includes(person.employeeId) ||
    (person.name !== 'Trinh Thi Nga' && !person.title?.toLowerCase().includes('team'))
  );

const WorkflowRoleBadge: React.FC<{ person: PersonnelMember }> = ({ person }) => {
  const part = isPartLeaderOf(person);
  if (person.role === 'LEADER') {
    return part ? (
      <span className="px-2 py-0.5 rounded-md text-[10px] font-bold border bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border-amber-300 dark:border-amber-800 inline-flex items-center gap-1">
        <Shield className="w-2.5 h-2.5 text-amber-700 dark:text-amber-400" />PART LEADER
      </span>
    ) : (
      <span className="px-2 py-0.5 rounded-md text-[10px] font-bold border bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300 border-indigo-300 dark:border-indigo-800 inline-flex items-center gap-1">
        <Shield className="w-2.5 h-2.5 text-indigo-600" />TEAM LEADER
      </span>
    );
  }
  if (person.role === 'TECHNICIAN') {
    return (
      <span className="px-2 py-0.5 rounded-md text-[10px] font-bold border bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700">TECHNICIAN</span>
    );
  }
  if (person.role === 'LEC') {
    return (
      <span className="px-2 py-0.5 rounded-md text-[10px] font-bold border bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300 border-purple-200 inline-flex items-center gap-1">
        <CheckCircle2 className="w-2.5 h-2.5 text-purple-600" />LEC REVIEWER
      </span>
    );
  }
  return (
    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold border bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300 border-blue-200">REQUESTOR</span>
  );
};

/**
 * Settings > People. With procurement-api the list is saved on the server: loaded from the EMS
 * employee directory or entered by hand, and each person's login name carries an app role that
 * an ADMIN grants here (ADMIN itself: super admins only). Before anybody is on the server the
 * list kept in this browser is shown, and an ADMIN can save it to the server.
 */
export const PersonnelTab: React.FC<PersonnelTabProps> = ({
  personnelList,
  filteredPersonnel,
  personnelRoleFilter,
  setPersonnelRoleFilter,
  personnelProcessFilter,
  setPersonnelProcessFilter,
  personnelSearch,
  setPersonnelSearch,
  allProcesses,
  onOpenAdd,
  onOpenEdit,
  onDelete,
  onOpenExcelImport,
  onExportCsv,
}) => {
  const { session, getToken, refreshSession } = useAuth();
  const { t } = useLanguage();
  const { personnelSource, personnelError, reloadPersonnel, uploadLocalPersonnel, teamsList } = useProcurement();
  const [emsOpen, setEmsOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // personnel.edit: ADMIN, and the LEC for the people of their department (the server checks it).
  // Granting an app role stays with users.role.grant (ADMIN).
  const perms = usePermissions();
  const signedIn = !!session;
  const [view, setView] = useMasterView();
  const canEdit = perms.editPersonnel;
  const canGrant = perms.grantRoles;
  const isSuper = !!session?.is_super_admin;
  const onServer = signedIn && personnelSource === 'server';
  // Signed in, the list is the server's: empty means nobody is saved there yet.
  const serverEmpty = onServer && personnelList.length === 0;
  const me = session?.user.sso_id.toLowerCase() ?? '';

  const run = async (key: string, action: () => Promise<string | null>) => {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      setNotice(await action());
    } catch (err) {
      setError(err instanceof ApiError ? `${err.detail} (${err.code})` : String(err));
    } finally {
      setBusy(null);
    }
  };

  const refreshFromEms = () =>
    run('refresh', async () => {
      const token = getToken();
      if (!token) return null;
      const res = await personnelApi.emsRefresh(token);
      await reloadPersonnel();
      return t(
        'people.refreshed',
        'EMS directory ({{when}}): {{updated}} updated, {{missing}} not in it. Departments to sync: {{departments}}.',
        {
          when: res.directory_synced_at ? new Date(res.directory_synced_at).toLocaleString() : '—',
          updated: res.updated.length,
          missing: res.not_found.length ? res.not_found.join(', ') : 0,
          departments: res.departments.join(', ') || '—',
        },
      );
    });

  const uploadLocal = () =>
    run('upload', async () => {
      const res = await uploadLocalPersonnel();
      return t('people.uploaded', 'Saved to the server: {{created}} added, {{skipped}} already there.', res);
    });

  const changeAppRole = (person: PersonnelMember, value: string) =>
    run(`role:${person.id}`, async () => {
      const token = getToken();
      if (!token || !person.ssoId) return null;
      const res = value === DEFAULT_ROLE
        ? await usersApi.reset(token, person.ssoId)
        : await usersApi.grant(token, person.ssoId, value as AppRole);
      if (res.sso_id === me) await refreshSession();
      await reloadPersonnel();
      return t('people.roleSaved', '{{name}} ({{user}}): {{role}}', { name: person.name, user: res.sso_id, role: res.role });
    });

  /** Super admins are fixed; ADMIN is granted or removed by a super admin only. */
  const roleLocked = (p: PersonnelMember) => !!p.isSuperAdmin || (!isSuper && p.appRole === 'ADMIN');

  return (
    <div className="space-y-4 animate-fadeIn">
      <div className="bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Users className="w-5 h-5 text-blue-600" />
              <span>{t('people.title', 'People & permissions')}</span>
              {signedIn && (
                <span
                  className={`ml-1 px-2 py-0.5 rounded-md text-[10px] font-bold inline-flex items-center gap-1 ${
                    onServer
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                  }`}
                >
                  <Server className="w-3 h-3" />
                  {onServer ? t('people.sourceServer', 'Saved on the server') : t('people.sourceLocal', 'This browser only')}
                </span>
              )}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 max-w-3xl">
              {t('people.intro', 'Engineers, LEC reviewers and leaders of the workflow. Load them from the EMS employee directory; the login name links a person to their sign-in and app role.')}
            </p>
          </div>

          {canEdit && (
            <div className="flex items-center gap-2 flex-wrap">
              {signedIn && (
                <button type="button" onClick={() => setEmsOpen(true)} className={`${btn} bg-blue-600 hover:bg-blue-700 text-white border-blue-600 font-bold`}>
                  <CloudDownload className="w-3.5 h-3.5" />
                  {t('common.addFromEms')}
                </button>
              )}
              {onServer && (
                <button type="button" onClick={() => void refreshFromEms()} disabled={busy !== null} className={`${btn} bg-surface dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50`}>
                  {busy === 'refresh' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                  {t('people.refreshEms', 'Refresh from EMS directory')}
                </button>
              )}
              {serverEmpty && (
                <button type="button" onClick={() => void uploadLocal()} disabled={busy !== null} className={`${btn} bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800 hover:bg-amber-100`}>
                  {busy === 'upload' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CloudUpload className="w-3.5 h-3.5" />}
                  {t('people.uploadLocal', 'Save this list to the server')}
                </button>
              )}
              {/* Signed in, people come from EMS (no typing, no made-up numbers); offline, by hand or pasted. */}
              {!signedIn && (
              <button type="button" onClick={onOpenExcelImport} className={`${btn} bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100`}>
                <FileSpreadsheet className="w-3.5 h-3.5" />
                {t('common.importExcel')}
              </button>
              )}
              <button type="button" onClick={onExportCsv} className={`${btn} bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-200`}>
                <Download className="w-3.5 h-3.5" />
                {t('common.exportCsv')}
              </button>
              {!signedIn && (
              <button type="button" onClick={onOpenAdd} className={`${btn} bg-surface dark:bg-slate-900 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800 hover:bg-blue-50 font-bold`}>
                <Plus className="w-4 h-4" />
                {t('people.add', 'Add by hand')}
              </button>
              )}
            </div>
          )}
        </div>

        {serverEmpty && (
          <p className="text-[11px] px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-900">
            {t('people.localNotice', 'Nobody is saved on the server yet: this is the list kept in this browser (sample data). Load people from EMS or save this list to the server; app roles can be granted once people are on the server.')}
          </p>
        )}
        {(error || personnelError) && (
          <p role="alert" className="text-[11px] px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900">
            {error || personnelError}
          </p>
        )}
        {notice && (
          <p role="status" className="text-[11px] px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900">
            {notice}
          </p>
        )}

        <OrgLinkPanel canEdit={canEdit} />

        <ViewSwitch view={view} onChange={setView} />
        {view !== 'grid' && (
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          <div>
            <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1 dark:text-slate-400" htmlFor="people-role">{t('people.filterRole', 'Workflow role')}</label>
            <select id="people-role" value={personnelRoleFilter} onChange={(e) => setPersonnelRoleFilter(e.target.value)} className={select}>
              <option value="ALL">{t('people.allRoles', 'All ({{count}})', { count: personnelList.length })}</option>
              {PERSONNEL_ROLE_ORDER.map((r) => (
                <option key={r} value={r}>{t(`personnel.role.${r}`, personnelRoleLabel(r))}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1 dark:text-slate-400" htmlFor="people-process">{t('people.process', 'Process')}</label>
            <select id="people-process" value={personnelProcessFilter} onChange={(e) => setPersonnelProcessFilter(e.target.value)} className={select}>
              <option value="ALL">{t('people.allProcesses', 'All processes')}</option>
              {allProcesses.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1 dark:text-slate-400" htmlFor="people-search">{t('people.searchList', 'Search')}</label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="people-search"
                type="text"
                value={personnelSearch}
                onChange={(e) => setPersonnelSearch(e.target.value)}
                placeholder={t('people.searchPlaceholder', 'Employee no., name, login name, team...')}
                className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200 outline-none"
              />
            </div>
          </div>
        </div>
        )}
      </div>

      {view === 'grid' ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-surface dark:bg-slate-900 shadow-sm p-4">
          <PeopleGrid canEdit={canEdit} />
        </div>
      ) : (
      <div className="w-full max-w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-surface dark:bg-slate-900 shadow-sm overflow-hidden">
        <div className="w-full overflow-x-auto">
          <table className="w-full min-w-[1000px] text-left text-xs table-auto">
            <thead className="bg-slate-50 dark:bg-slate-800/60 font-semibold uppercase tracking-wider text-[11px] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-3 px-3 w-28">{t('people.employeeNo', 'Employee no.')}</th>
                <th className="py-3 px-3 min-w-[180px]">{t('people.name', 'Name')}</th>
                {signedIn && <th className="py-3 px-3 w-48">{t('people.appRole', 'Login & app role')}</th>}
                <th className="py-3 px-3 w-28">{t('people.filterRole', 'Workflow role')}</th>
                <th className="py-3 px-3 w-32">{t('personnel.processes', 'Processes')}</th>
                <th className="py-3 px-3 min-w-[180px]">{t('people.teamDept', 'Team / department')}</th>
                <th className="py-3 px-3 min-w-[140px]">{t('people.notes', 'Notes')}</th>
                {canEdit && <th className="py-3 px-3 w-20 text-right" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
              {filteredPersonnel.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-500 dark:text-slate-400">{t('people.none', 'Nobody matches the filters.')}</td>
                </tr>
              ) : (
                filteredPersonnel.map((person) => (
                  <tr key={person.id} className={`hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors ${person.isActive ? '' : 'opacity-50'}`}>
                    <td className="py-2.5 px-3 font-mono font-bold text-blue-600 dark:text-blue-400">
                      {person.employeeId}
                      {person.source === 'EMS' && (
                        <span className="block text-[10px] font-sans font-bold text-emerald-700 dark:text-emerald-400" title={person.emsSyncedAt ? new Date(person.emsSyncedAt).toLocaleString() : ''}>EMS</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-bold text-slate-900 dark:text-slate-100">{person.name}</div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-500 font-medium">
                        {[person.title, person.email].filter(Boolean).join(' · ') || '—'}
                      </div>
                    </td>
                    {signedIn && (
                      <td className="py-2.5 px-3">
                        {!person.ssoId ? (
                          <span className="text-[10px] text-slate-500 dark:text-slate-400">{t('people.noLogin', 'No login name')}</span>
                        ) : (
                          <div className="space-y-1">
                            <div className="font-mono text-[11px] text-slate-600 dark:text-slate-300 flex items-center gap-1">
                              {person.isSuperAdmin && <Crown className="w-3 h-3 text-amber-700 dark:text-amber-400" aria-label="super admin" />}
                              {person.ssoId}
                            </div>
                            {onServer && canGrant && !roleLocked(person) ? (
                              <div className="flex items-center gap-1">
                                <select
                                  aria-label={t('people.appRoleOf', 'App role of {{name}}', { name: person.name })}
                                  value={person.appRoleGranted ? person.appRole ?? DEFAULT_ROLE : DEFAULT_ROLE}
                                  disabled={busy !== null}
                                  onChange={(e) => void changeAppRole(person, e.target.value)}
                                  className="px-1.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-semibold"
                                >
                                  <option value={DEFAULT_ROLE}>{t('people.defaultRole', 'Default role')}</option>
                                  {APP_ROLES.filter((r) => isSuper || r !== 'ADMIN').map((r) => (
                                    <option key={r} value={r}>{roleLabel(r)}</option>
                                  ))}
                                </select>
                                {busy === `role:${person.id}` && <Loader2 className="w-3 h-3 animate-spin text-slate-400" />}
                              </div>
                            ) : (
                              person.appRole && (
                                <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${person.appRole === 'ADMIN' ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>
                                  {person.appRole}
                                </span>
                              )
                            )}
                          </div>
                        )}
                      </td>
                    )}
                    <td className="py-2.5 px-3"><WorkflowRoleBadge person={person} /></td>
                    <td className="py-2.5 px-3">
                      <CodeTags codes={processesOf(person)} max={4} />
                      {processesOf(person).length > 1 && person.process && (
                        <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">{t('personnel.currentIs', 'Now: {{process}}', { process: person.process })}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300 max-w-[240px]">
                      <div className="font-semibold truncate" title={person.team}>{person.team || '—'}</div>
                      {person.department && <div className="text-[10px] text-slate-500 truncate dark:text-slate-400" title={person.department}>{person.department}</div>}
                    </td>
                    <td className="py-2.5 px-3 text-slate-500 dark:text-slate-400 text-[11px] truncate max-w-[200px]" title={person.notes}>{person.notes || '—'}</td>
                    {canEdit && (
                      <td className="py-2.5 px-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button type="button" onClick={() => onOpenEdit(person)} className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-lg dark:text-slate-400" title={t('people.edit', 'Edit')}>
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button type="button" onClick={() => onDelete(person.id, person.name)} className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg dark:text-slate-400" title={t('common.delete')}>
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
      )}

      {emsOpen && (
        <EmsEmployeeSearchModal
          open={emsOpen}
          teamsList={teamsList}
          allProcesses={allProcesses}
          onClose={() => setEmsOpen(false)}
          onImported={async (created, updated) => {
            await reloadPersonnel();
            setNotice(t('people.imported', 'EMS: {{created}} added, {{updated}} refreshed.', { created, updated }));
          }}
        />
      )}
    </div>
  );
};
