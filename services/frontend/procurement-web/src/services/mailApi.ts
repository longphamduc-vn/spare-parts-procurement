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
  /** The formatted mail; procurement-api cleans it before it goes out. */
  html?: string;
}

export const mailApi = {
  /** Sends through the company webmail (procurement-api -> ops-workflow), from the SSO user of the engine PC. */
  send: (token: string, mail: MailToSend) =>
    request<{ sent: boolean; to: string[]; cc: string[] }>('/api/v1/mail/send', { method: 'POST', token, body: { cc: [], ...mail } }),
};
