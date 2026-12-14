import React, { useMemo, useState } from 'react';
import { ArrowRight, Link2, Loader2 } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { useMasterData } from '../../../context/MasterDataContext';
import { useProcurement } from '../../../context/ProcurementContext';
import { partToApi } from '../../../services/masterApi';
import { departmentTeamIndex, partForDepartment, teamMoves, unlinkedDepartments } from '../../../utils/orgMap';

const box = 'rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50/60 dark:bg-amber-950/20 p-3 space-y-2';
const btn =
  'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50';

/**
 * Keeps people and teams in step with EMS: an EMS department no team carries is linked to a team
 * once (it becomes a part of that team), and a person whose department now belongs to another
 * team is moved there. Nothing is typed: the team comes from the department.
 */
export const OrgLinkPanel: React.FC<{ canEdit: boolean }> = ({ canEdit }) => {
  const { t } = useLanguage();
  const { personnelList, updatePersonnel, teamsList } = useProcurement();
  const { parts, units, saveBatch } = useMasterData();
  const index = useMemo(() => departmentTeamIndex({ teams: teamsList, parts, units }), [teamsList, parts, units]);
  const unlinked = useMemo(() => unlinkedDepartments(personnelList, index), [personnelList, index]);
  const moves = useMemo(() => teamMoves(personnelList, index), [personnelList, index]);
  const activeTeams = teamsList.filter((tm) => tm.active);
  const [pick, setPick] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!canEdit || (!unlinked.length && !moves.length)) return null;

  const link = async (department: string) => {
    const team = teamsList.find((tm) => tm.id === pick[department]);
    if (!team) return;
    setBusy(department);
    setError(null);
    const part = partForDepartment(department, team, new Set(parts.map((p) => p.code)));
    const problems = await saveBatch('parts', [partToApi(part)], []);
    if (problems.length) setError(problems.map((p) => p.message).join('; '));
    setBusy(null);
  };

  const move = async (ids: string[]) => {
    setBusy(ids.length > 1 ? 'all' : ids[0]);
    setError(null);
    try {
      for (const m of moves.filter((x) => ids.includes(x.person.id))) await updatePersonnel(m.person.id, { team: m.to.name });
    } catch (err) {
      setError(String(err instanceof Error ? err.message : err));
    }
    setBusy(null);
  };

  return (
    <div className="space-y-2 text-xs" aria-label="EMS departments and teams">
      {unlinked.length > 0 && (
        <div className={box}>
          <p className="font-bold text-amber-800 dark:text-amber-300">
            {t('org.unlinkedTitle', 'EMS departments without a team')} ({unlinked.length})
          </p>
          <p className="text-[11px] text-slate-600 dark:text-slate-400">
            {t('org.unlinkedHint', 'Link each department to its team once: it becomes a part of the team and its people get the team automatically.')}
          </p>
          {unlinked.map((u) => (
            <div key={u.department} className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-slate-800 dark:text-slate-200">{u.department}</span>
              <span className="text-slate-500 dark:text-slate-400">· {u.people} {t('org.people', 'people')}</span>
              <select
                aria-label={`${t('org.teamFor', 'Team for')} ${u.department}`}
                value={pick[u.department] ?? ''}
                onChange={(e) => setPick({ ...pick, [u.department]: e.target.value })}
                className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              >
                <option value="">{t('org.pickTeam', 'Pick a team…')}</option>
                {activeTeams.map((tm) => <option key={tm.id} value={tm.id}>{tm.name}</option>)}
              </select>
              <button type="button" className={btn} disabled={!pick[u.department] || busy !== null} onClick={() => void link(u.department)}>
                {busy === u.department ? <Loader2 className="w-3 h-3 animate-spin" /> : <Link2 className="w-3 h-3" />}
                {t('org.link', 'Link')}
              </button>
            </div>
          ))}
        </div>
      )}
      {moves.length > 0 && (
        <div className={box}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-bold text-amber-800 dark:text-amber-300">
              {t('org.movesTitle', 'People whose EMS department is in another team')} ({moves.length})
            </p>
            <button type="button" className={btn} disabled={busy !== null} onClick={() => void move(moves.map((m) => m.person.id))}>
              {busy === 'all' && <Loader2 className="w-3 h-3 animate-spin" />}
              {t('org.moveAll', 'Move all')}
            </button>
          </div>
          {moves.map((m) => (
            <div key={m.person.id} className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-slate-800 dark:text-slate-200">{m.person.name}</span>
              <span className="text-slate-500 dark:text-slate-400">({m.person.employeeId}{m.person.role !== 'ENGINEER' ? ` · ${m.person.role}` : ''})</span>
              <span className="text-slate-500 dark:text-slate-400">{m.from || '—'}</span>
              <ArrowRight className="w-3 h-3 text-slate-400" />
              <span className="font-semibold">{m.to.name}</span>
              <button type="button" className={btn} disabled={busy !== null} onClick={() => void move([m.person.id])}>
                {busy === m.person.id && <Loader2 className="w-3 h-3 animate-spin" />}
                {t('org.move', 'Move')}
              </button>
            </div>
          ))}
        </div>
      )}
      {error && <p role="alert" className="text-rose-600">{error}</p>}
    </div>
  );
};
