import { useAuth } from '../../../context/AuthContext';
import { isSsoDataMode } from '../../../data/dataMode';
import { mailApi } from '../../../services/mailApi';
import { listMail, type MailGroup, type MailTemplate, type SourcingContact } from '../../../utils/sourcing';
import { useMailSignature } from './useMailSignature';

/**
 * Sends a list mail with the user's signature through the company webmail. Signed out (sample
 * data) nothing is sent: `canSend` is false and callers only record the request.
 */
export function useListMail() {
  const { getToken } = useAuth();
  const signature = useMailSignature();
  const canSend = isSsoDataMode();

  /** Resolves to the error text, or null once the webmail took the mail. */
  const send = async (tpl: MailTemplate, groups: readonly MailGroup[], to: SourcingContact, lecName: string): Promise<string | null> => {
    const token = getToken();
    if (!token) return 'Not signed in';
    const mail = listMail(tpl, groups, to, lecName, signature.html);
    try {
      await mailApi.send(token, {
        to: mail.to.map((email) => ({ email, name: to.name })),
        cc: mail.cc.map((email) => ({ email })),
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
      });
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : String(err);
    }
  };
  return { canSend, send };
}
