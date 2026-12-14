import type { BadgeVariant } from '../components/common/Badge';

/**
 * The one colour per ops-workflow run / step status (frontend-ui.md): running blue, waiting for an
 * approval amber, succeeded emerald, failed rose, pending / cancelled / skipped slate.
 * Labels are `ops.status.<status>` in translations.ts.
 */
export const RUN_STATUSES = ['pending', 'running', 'waiting_approval', 'success', 'failed', 'cancelled'] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

const VARIANT: Record<RunStatus | 'skipped', BadgeVariant> = {
  pending: 'neutral',
  running: 'blue',
  waiting_approval: 'warning',
  success: 'success',
  failed: 'danger',
  cancelled: 'neutral',
  skipped: 'neutral',
};

export const runStatusVariant = (status: string): BadgeVariant =>
  VARIANT[status as keyof typeof VARIANT] ?? 'neutral';

export const runStatusKey = (status: string) => `ops.status.${status}`;

/** The run may still change: it is polled fast, and it can be cancelled. */
export const isRunActive = (status: string | undefined) =>
  status === 'pending' || status === 'running' || status === 'waiting_approval';

/** Poll every 2 s while a run is moving (live step progress), else every 8 s. */
export const ACTIVE_POLL_MS = 2000;
export const IDLE_POLL_MS = 8000;

export const pollMsFor = (status: string | undefined) =>
  status === 'pending' || status === 'running' ? ACTIVE_POLL_MS : IDLE_POLL_MS;
