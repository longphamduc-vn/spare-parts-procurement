import type { Translate } from '../../../../i18n/translate';
import type { EmsSyncStatus } from '../../../../services/emsPoApi';
import { ApiError } from '../../../../services/procurementApi';

/** Codes procurement-api gives the EMS sync calls, with their English text. */
const ERROR_TEXT: Record<string, string> = {
  SYNC_ALREADY_RUNNING: 'A sync is already running: wait for it or stop it first.',
  NO_BLOCK_CHOSEN: 'Choose at least one month to load.',
  CONFIG_CHANGED: 'Someone saved the settings in the meantime: reload them and try again.',
  CONFIG_INVALID: 'A setting is out of range: {{message}}',
};

/** The text of a failed EMS sync call, translated by its code. */
export function syncErrorText(t: Translate, err: unknown): string {
  if (err instanceof ApiError) {
    if (err.network) return t('emsSync.errors.network', 'procurement-api does not answer.');
    const known = ERROR_TEXT[err.code];
    if (known) return t(`emsSync.errors.${err.code}`, known, { message: err.detail });
    return t('emsSync.errors.other', 'The server refused ({{code}}): {{message}}', { code: err.code, message: err.detail });
  }
  return t('emsSync.errors.other', 'The server refused ({{code}}): {{message}}', { code: 'ERROR', message: String(err) });
}

/**
 * An error that comes from SSO: EMS needs the PC's sign-in before the next run. A block keeps
 * "SSO_…: detail", a run "EMS needs the SSO login of the PC (SSO_…): detail" (ems_po_sync.py).
 */
export const isSsoError = (error: string) => /(^|\()SSO/.test(error);

export function progressPercent(status: EmsSyncStatus): number {
  if (status.blocks_total <= 0) return status.running ? 0 : 100;
  const processed = status.blocks_done + status.blocks_failed;
  return Math.min(100, Math.max(0, Math.round((processed / status.blocks_total) * 100)));
}
