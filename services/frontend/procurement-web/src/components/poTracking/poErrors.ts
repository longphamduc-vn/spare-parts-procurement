import type { Translate } from '../../i18n/translate';
import { ApiError } from '../../services/procurementApi';

/** Codes procurement-api gives the PO tracking calls, with their English text. */
const ERROR_TEXT: Record<string, string> = {
  CORRECTIONS_INVALID: 'Some rows cannot be applied: nothing was saved. {{message}}',
  NOTE_REQUIRED: 'Say why the line is set aside.',
  NOT_FOUND: 'This line is no longer stored: load its month again.',
  FORBIDDEN: 'Your role cannot do this.',
};

/** The error of a call made with no procurement-api token. */
export const SIGNED_OUT = 'SIGNED_OUT';

/** The text of a failed PO tracking call, translated by its code. */
export function poErrorText(t: Translate, err: unknown): string {
  if (err === SIGNED_OUT) return t('poTracking.errors.signedOut', 'Sign in to procurement-api first.');
  if (err instanceof ApiError) {
    if (err.network) return t('poTracking.errors.network', 'procurement-api does not answer.');
    const known = ERROR_TEXT[err.code];
    if (known) return t(`poTracking.errors.${err.code}`, known, { message: err.detail });
    return t('poTracking.errors.other', 'The server refused ({{code}}): {{message}}', { code: err.code, message: err.detail });
  }
  return t('poTracking.errors.other', 'The server refused ({{code}}): {{message}}', { code: 'ERROR', message: String(err) });
}
