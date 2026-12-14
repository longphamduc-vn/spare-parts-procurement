import type { DemandReasonConfig, PolicySettings } from '../types';

/** Built-in purchase reasons; Settings > Reasons edits the stored copy. */
export const DEFAULT_DEMAND_REASONS: DemandReasonConfig[] = [
  {
    code: 'BM',
    label: 'Breakdown Maintenance (Line Stoppage)',
    priority: 'URGENT',
    impactDescription: 'Machine down or critical station stalled; requires immediate emergency resolution.',
    badgeColor: 'rose'
  },
  {
    code: 'MP',
    label: 'Periodic PM Overhaul',
    priority: 'MEDIUM',
    impactDescription: 'Scheduled monthly/quarterly cleanroom overhaul and component cycle replacement.',
    badgeColor: 'emerald'
  },
  {
    code: 'Setup',
    label: 'Machine Tooling Setup & Fixture Alignment',
    priority: 'HIGH',
    impactDescription: 'Tooling swap, nozzle conversion, or new fixture installation.',
    badgeColor: 'purple'
  },
  {
    code: 'MC',
    label: 'Model Change / Line Conversion',
    priority: 'HIGH',
    impactDescription: 'Product line switchover, mechanical guide change, sensor retuning.',
    badgeColor: 'amber'
  },
  {
    code: 'Setup/MC',
    label: 'Combined Setup & Model Conversion',
    priority: 'HIGH',
    impactDescription: 'Comprehensive setup and model conversion procedure.',
    badgeColor: 'purple'
  },
  {
    code: 'PD',
    label: 'Production Demand (Volume Surge)',
    priority: 'HIGH',
    impactDescription: 'Safety buffer stock replenishment for planned volume ramp and shift run-rate.',
    badgeColor: 'blue'
  }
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
