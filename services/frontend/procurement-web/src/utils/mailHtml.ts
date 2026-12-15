/**
 * The mails LEC sends, as HTML: a template written in the rich text editor, its placeholders
 * filled (values escaped), the list of codes as a table and the sender's signature. DOMPurify
 * keeps only plain formatting; procurement-api cleans it again before it goes out.
 */
import DOMPurify from 'dompurify';

/** The sender's own part of the signature: from People, each field may be typed over. */
export interface PersonSignature {
  name: string;
  team: string;
  phone: string;
  email: string;
}

/** The company part, the same for everyone (Setup › Contacts › Mail templates). */
export interface CompanySignature {
  company: string;
  address: string;
  /** Confidentiality notice under the signature; blank lines split it into paragraphs. */
  notice: string;
}

export const MAIL_FONT = "font-family: 'Segoe UI', sans-serif; font-size: 10pt;";
const NOTICE_FONT = "font-family: 'Segoe UI', sans-serif; font-size: 9pt; color: rgb(140, 140, 140);";

export const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const lines = (s: string) => escapeHtml(s).replace(/\n/g, '<br>');

/** A body saved before the editor (plain text): one paragraph per line. */
export const textToHtml = (text: string) => (/<(p|div|br|b|strong|i|em|u|span|ul|ol|li|table|h[1-3])\b[^>]*>/i.test(text) ? text : text.split('\n').map((l) => `<p>${l ? escapeHtml(l) : '<br>'}</p>`).join(''));

export function signatureHtml(person: PersonSignature, company: CompanySignature): string {
  const p = (inner: string) => `<p style="margin-left: 2.25pt; ${MAIL_FONT}">${inner}</p>`;
  const teamLine = [person.team, company.company].filter(Boolean).map(escapeHtml).join(' | ');
  const contact = [person.phone && `📱 ${escapeHtml(person.phone)}`, person.email && `✉ ${escapeHtml(person.email)}`, company.address && lines(company.address)]
    .filter(Boolean)
    .join('<br>');
  const notice = company.notice.trim()
    ? `<div style="border-top: 1pt solid rgb(200, 200, 200); border-bottom: 1pt solid rgb(200, 200, 200); padding: 1pt 0; margin-left: 2.25pt;">${company.notice
        .trim()
        .split(/\n\s*\n/)
        .map((para) => `<p style="${NOTICE_FONT}"><i>${lines(para)}</i></p>`)
        .join('')}</div>`
    : '';
  return [p(`<b>${escapeHtml(person.name)}</b>`), teamLine && p(teamLine), contact && p(contact), notice].filter(Boolean).join('');
}

/** The codes of a mail as a table: no, code, description, maker / model, quantity, needed by, requisitions. */
export function itemsTable(rows: readonly string[][], header: readonly string[]): string {
  const cell = (tag: 'th' | 'td', v: string) => `<${tag} style="border: 1px solid rgb(200, 200, 200); padding: 2px 6px; ${MAIL_FONT}">${escapeHtml(v)}</${tag}>`;
  return `<table style="border-collapse: collapse;"><thead><tr>${header.map((h) => cell('th', h)).join('')}</tr></thead><tbody>${rows
    .map((r) => `<tr>${r.map((v) => cell('td', v)).join('')}</tr>`)
    .join('')}</tbody></table>`;
}

/** {name} placeholders: values escaped; {items} takes the table as it is. Unknown names stay. */
export function fillHtml(html: string, vars: Record<string, string | number | undefined>, items: string): string {
  // The editor keeps {items} in a paragraph of its own, and a table may not sit inside a <p>.
  return html.replace(/<p>\s*\{items\}\s*<\/p>/g, '{items}').replace(/\{([a-z_]+)\}/g, (all, name: string) => {
    if (name === 'items') return items;
    if (!(name in vars)) return all;
    const v = vars[name];
    return v === undefined || v === '' ? '—' : escapeHtml(String(v));
  });
}

/** The whole mail: body in the mail font, then the signature, cleaned of anything but formatting. */
export function mailDocument(bodyHtml: string, signature: string): string {
  return DOMPurify.sanitize(`<div style="${MAIL_FONT}">${bodyHtml}${signature ? `<br>${signature}` : ''}</div>`, { USE_PROFILES: { html: true } });
}

/** The plain text of a mail (sent with the HTML, for mail programs that show text only). */
export function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|tr|li)>/gi, '\n'), 'text/html');
  return (doc.body.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim();
}
