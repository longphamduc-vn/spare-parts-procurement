import React, { useMemo } from 'react';
import { useLanguage } from '../../context/LanguageContext';
import { useMasterData } from '../../context/MasterDataContext';
import { useProcurement } from '../../context/ProcurementContext';
import { useFollowedState } from '../../hooks/useFollowedState';
import { isAnyTeam } from '../../utils/currentScope';
import { isAnyProcess } from '../../utils/masterData';
import { inputClass } from '../common/Drawer';

/** A team and a process to show; '' is every one. */
export interface Scope {
  team: string;
  process: string;
}

/**
 * The team and process filters of the master data pages. They start from the header's team and
 * process ("all" there: every one) and follow it when it changes; the page may pick another.
 */
export function useScopeFilter() {
  const { currentTeam, currentProcess } = useProcurement();
  const header: Scope = { team: isAnyTeam(currentTeam) ? '' : currentTeam, process: isAnyProcess(currentProcess) ? '' : currentProcess };
  const [team, setTeam] = useFollowedState(header.team);
  const [process, setProcess] = useFollowedState(header.process);
  const scope = useMemo<Scope>(() => ({ team, process }), [team, process]);
  return {
    scope,
    setTeam,
    setProcess,
    /** True when the filters differ from the header's. */
    changed: team !== header.team || process !== header.process,
    reset: () => (setTeam(header.team), setProcess(header.process)),
  };
}

export type ScopeFilterState = ReturnType<typeof useScopeFilter>;

const TEAM_SELECT = `${inputClass} !w-full sm:!w-64 xl:!w-72`;
const PROCESS_SELECT = `${inputClass} !w-full sm:!w-44`;

/** The two selects, next to the find of a page; `process: false` leaves the process out. */
export const ScopeFilter: React.FC<{ filter: ScopeFilterState; process?: boolean }> = ({ filter, process = true }) => {
  const { t } = useLanguage();
  const { teamsList } = useProcurement();
  const { processes } = useMasterData();
  const teams = [...teamsList].sort((a, b) => a.id.localeCompare(b.id));
  const selectedTeam = teams.find((tm) => tm.id === filter.scope.team);
  const selectedTeamTitle = selectedTeam ? (selectedTeam.name ? `${selectedTeam.id} · ${selectedTeam.name}` : selectedTeam.id) : undefined;
  const selectedProcess = processes.find((p) => p.code === filter.scope.process);
  const selectedProcessTitle = selectedProcess ? selectedProcess.name || selectedProcess.code : undefined;
  return (
    <>
      <select value={filter.scope.team} onChange={(e) => filter.setTeam(e.target.value)} title={selectedTeamTitle} aria-label={t('setup.scope.team')} className={TEAM_SELECT}>
        <option value="">{t('header.allTeams')}</option>
        {teams.map((tm) => <option key={tm.id} value={tm.id}>{tm.name ? `${tm.id} · ${tm.name}` : tm.id}</option>)}
      </select>
      {process && (
        <select value={filter.scope.process} onChange={(e) => filter.setProcess(e.target.value)} title={selectedProcessTitle} aria-label={t('setup.scope.process')} className={PROCESS_SELECT}>
          <option value="">{t('header.allProcesses')}</option>
          {processes.filter((p) => p.active || p.code === filter.scope.process).map((p) => <option key={p.code} value={p.code}>{p.name || p.code}</option>)}
        </select>
      )}
    </>
  );
};
