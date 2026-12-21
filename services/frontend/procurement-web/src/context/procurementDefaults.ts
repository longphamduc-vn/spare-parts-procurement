import type { DemandReasonConfig, PolicySettings } from '../types';

/**
 * Demand types entered with a purchase. Why the part is bought is the purchase reason
 * (utils/purchaseReasons.ts), chosen beside it; admins edit these in Settings.
 */
export const DEFAULT_DEMAND_REASONS: DemandReasonConfig[] = [
  { code: 'MP', label: 'Mass production', priority: 'MEDIUM', impactDescription: 'Parts used to keep mass production running.', badgeColor: 'blue' },
  { code: 'Safety stock', label: 'Safety stock', priority: 'MEDIUM', impactDescription: 'Restock to the safety stock level.', badgeColor: 'emerald' },
  { code: 'Setup', label: 'Setup', priority: 'HIGH', impactDescription: 'Tooling, fixture or model set-up.', badgeColor: 'purple' },
  { code: 'Dev', label: 'Development', priority: 'MEDIUM', impactDescription: 'New model, new machine or improvement.', badgeColor: 'amber' },
  { code: 'PM', label: 'Preventive maintenance', priority: 'MEDIUM', impactDescription: 'Scheduled maintenance.', badgeColor: 'emerald' },
];

export const DEFAULT_POLICY_SETTINGS: PolicySettings = {
  agingThresholdDays: 180,
  autoApproveLimitUSD: 1000,
  autoBlockDisuse: true,
  enforceCiCheck: true,
  enforceEbomEmLength: true,
  engineApiUrl: '/papi/api/v1',
  emsSimulationUrl: import.meta.env.VITE_EMS_SIM_URL || '/ems'
};
