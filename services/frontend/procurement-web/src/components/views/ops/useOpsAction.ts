import { useCallback, useState } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useConfirm, type ConfirmOptions } from '../../common/Confirm';
import { useToast } from '../../common/Toast';
import { opsErrorText } from './useOpsLoad';

export interface ActionOptions<T> {
  /** Asked first; the action runs only on yes. */
  confirm?: ConfirmOptions;
  /** The toast after success. */
  done: (result: T) => string;
}

/**
 * Runs one Operations action: asks first when told, then shows the result or the reason it failed
 * in a toast. `busy` is the id of the action running (its button waits).
 */
export function useOpsAction() {
  const { getToken } = useAuth();
  const { t } = useLanguage();
  const notify = useToast();
  const ask = useConfirm();
  const [busy, setBusy] = useState<string | null>(null);

  const act = useCallback(
    async <T,>(id: string, call: (token: string) => Promise<T>, { confirm, done }: ActionOptions<T>): Promise<T | null> => {
      if (confirm && !(await ask(confirm))) return null;
      const token = getToken();
      if (!token) {
        notify(t('ops.error.signedOut', 'Sign in again to do this.'), { tone: 'warning' });
        return null;
      }
      setBusy(id);
      try {
        const result = await call(token);
        notify(done(result));
        return result;
      } catch (err) {
        notify(opsErrorText(err, t), { tone: 'warning' });
        return null;
      } finally {
        setBusy(null);
      }
    },
    [ask, getToken, notify, t],
  );
  return { busy, act };
}
