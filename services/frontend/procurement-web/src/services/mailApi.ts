import { request } from './procurementApi';

export interface MailRecipient {
  email: string;
  name?: string;
}

export interface MailToSend {
  to: MailRecipient[];
  cc?: MailRecipient[];
  subject: string;
  text: string;
}

/** Parts of a mailto: link (as listMail builds it): addresses, subject and body. */
export function mailtoParts(href: string): { to: string[]; cc: string[]; subject: string; body: string } {
  const [addr, query = ''] = href.replace(/^mailto:/, '').split('?');
  const params = new URLSearchParams(query);
  const split = (s: string | null) => (s ?? '').split(/[;,]/).map((x) => x.trim()).filter(Boolean);
  return { to: split(decodeURIComponent(addr)), cc: split(params.get('cc')), subject: params.get('subject') ?? '', body: params.get('body') ?? '' };
}

export const mailApi = {
  /** Sends through the company webmail (procurement-api -> ops-workflow), from the SSO user of the engine PC. */
  send: (token: string, mail: MailToSend) =>
    request<{ sent: boolean; to: string[]; cc: string[] }>('/api/v1/mail/send', { method: 'POST', token, body: { cc: [], ...mail } }),
};
