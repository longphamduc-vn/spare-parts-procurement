import { useCallback } from 'react';
import { usePersistentState } from './usePersistentState';
import { offlineData } from '../data/offlineData';
import { DEFAULT_DEMAND_REASONS, DEFAULT_POLICY_SETTINGS } from '../context/procurementDefaults';
import type { DemandReasonConfig, LecReviewerConfig, PolicySettings, TeamConfig } from '../types';

/** Settings kept in the browser: purchase reasons, teams, LEC reviewers, the active reviewer and the policy. */
export function useProcurementSettings() {
  const [demandReasons, updateDemandReasons, resetDemandReasons] =
    usePersistentState<DemandReasonConfig[]>('ops_procurement_demand_reasons_v2', DEFAULT_DEMAND_REASONS);
  const [teamsList, updateTeamsList, resetTeamsList] =
    usePersistentState<TeamConfig[]>('ops_procurement_teams_list', () => offlineData().teams);
  const [lecReviewers, updateLecReviewers, resetLecReviewers] =
    usePersistentState<LecReviewerConfig[]>('ops_procurement_lec_reviewers', () => offlineData().lecReviewers);
  const [activeLecReviewerId, setActiveLecReviewerId, resetActiveLecReviewerId] =
    usePersistentState<string>('ops_procurement_active_reviewer_id', 'lec-1', { raw: true });
  const [policySettings, setPolicySettings, resetPolicySettings] =
    usePersistentState<PolicySettings>('ops_procurement_policy_settings', DEFAULT_POLICY_SETTINGS);

  const updatePolicySettings = useCallback(
    (changes: Partial<PolicySettings>) => setPolicySettings((prev) => ({ ...prev, ...changes })),
    [setPolicySettings],
  );

  const resetToDefaultSettings = useCallback(() => {
    resetDemandReasons();
    resetTeamsList();
    resetLecReviewers();
    resetActiveLecReviewerId();
    resetPolicySettings();
  }, [resetDemandReasons, resetTeamsList, resetLecReviewers, resetActiveLecReviewerId, resetPolicySettings]);

  return {
    demandReasons, updateDemandReasons, teamsList, updateTeamsList, lecReviewers, updateLecReviewers,
    activeLecReviewerId, setActiveLecReviewerId, policySettings, updatePolicySettings, resetToDefaultSettings,
  };
}
