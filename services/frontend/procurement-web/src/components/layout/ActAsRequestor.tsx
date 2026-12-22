import React, { useMemo } from 'react';
import { UserRound } from 'lucide-react';
import { useProcurement } from '../../context/ProcurementContext';
import { useLanguage } from '../../context/LanguageContext';

/**
 * Admin test: pick a person of People to work as and register requisitions for (procurement-api
 * lets an admin name the requestor). Every call still goes to the server as the admin.
 */
export const ActAsRequestor: React.FC = () => {
  const { personnelList, actingAs, actAsRequestor } = useProcurement();
  const { t } = useLanguage();
  const people = useMemo(
    () => personnelList.filter((p) => p.employeeId).sort((a, b) => a.name.localeCompare(b.name)),
    [personnelList],
  );
  if (!people.length) return null;

  const pick = (employeeId: string) => {
    const p = people.find((x) => x.employeeId === employeeId);
    actAsRequestor(p ? { employeeId: p.employeeId, name: p.name, team: p.team, process: p.process } : null);
  };

  return (
    <div
      className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs"
      title={t('header.actAsTip')}
    >
      <UserRound className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
      <select
        aria-label={t('header.actAs')}
        value={actingAs?.employeeId ?? ''}
        onChange={(e) => pick(e.target.value)}
        className="max-w-[180px] bg-transparent font-bold text-blue-600 dark:text-blue-400 outline-none cursor-pointer text-xs"
      >
        <option value="" className="bg-surface dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-medium">
          {t('header.actAs')}: {t('header.actAsSelf')}
        </option>
        {people.map((p) => (
          <option key={p.employeeId} value={p.employeeId} className="bg-surface dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-medium">
            {p.name} · {p.employeeId}
          </option>
        ))}
      </select>
      {actingAs && (
        <span className="ml-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300 text-[10px] font-bold">
          {t('header.actAsBadge')}
        </span>
      )}
    </div>
  );
};
