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

// The look of the company's own mails: Segoe UI 10pt, paragraphs 2.25pt in, no space between
// them (an empty paragraph makes the gap), symbols in Segoe UI Symbol, the notice in grey.
export const MAIL_FONT = "font-family: 'Segoe UI', sans-serif; font-size: 10pt;";
const P_STYLE = 'margin: 0 0 0 2.25pt; line-height: 1.2;';
const SYMBOL_FONT = "font-family: 'Segoe UI Symbol', sans-serif; font-size: 10pt;";
const GREY = 'color: rgb(140, 140, 140);';
const NOTICE_SIZES = ['10pt', '9pt'];

export const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const lines = (s: string) => escapeHtml(s).replace(/\n/g, '<br>');

/** A body saved before the editor (plain text): one paragraph per line. */
export const textToHtml = (text: string) => (/<(p|div|br|b|strong|i|em|u|span|ul|ol|li|table|h[1-3])\b[^>]*>/i.test(text) ? text : text.split('\n').map((l) => `<p>${l ? escapeHtml(l) : '<br>'}</p>`).join(''));

const span = (inner: string, style = MAIL_FONT) => `<span style="${style}">${inner}</span>`;
const para = (inner: string, style = P_STYLE) => `<p style="${style}">${inner}</p>`;
const blank = para(span('&nbsp;'));

/** The notice box: grey lines above and below, "⚠️ Warning", then each paragraph small and italic. */
function noticeHtml(notice: string): string {
  const paras = notice.trim().split(/\n\s*\n/);
  const body = paras
    .map((text, i) => {
      const size = NOTICE_SIZES[Math.min(i, NOTICE_SIZES.length - 1)];
      return `<i><sub>${span(lines(text), `${GREY} font-family: 'Segoe UI', sans-serif; font-size: ${size};`)}</sub></i>`;
    })
    .join(`</p><p style="padding: 0;"><i><sub>${span('&nbsp;', `${GREY} ${MAIL_FONT}`)}</sub></i></p><p style="padding: 0;">`);
  return `<div style="border-top: 1pt solid rgb(200, 200, 200); border-bottom: 1pt solid rgb(200, 200, 200); padding: 1pt 0; margin: 0 0 0 2.25pt;"><p style="padding: 0;">${span('⚠️', `${GREY} ${SYMBOL_FONT}`)}${span('&nbsp;<b><i>Warning</i></b><br>', `${GREY} ${MAIL_FONT}`)}${body}</p></div>`;
}

/** The signature as in the company's mails: bold name, "team | company", 📱 phone, ✉ e-mail, address, notice. */
export function signatureHtml(person: PersonSignature, company: CompanySignature): string {
  const teamLine = [person.team, company.company].filter(Boolean).map(escapeHtml).join(' |&nbsp;');
  const contact = [
    person.phone && `${span('📱', SYMBOL_FONT)}${span(`&nbsp;${escapeHtml(person.phone)}`)}`,
    person.email && `${span('✉', SYMBOL_FONT)}${span(`&nbsp;${escapeHtml(person.email)}`)}`,
    company.address && span(lines(company.address)),
  ]
    .filter(Boolean)
    .join(span('<br>'));
  return [
    para(span(`<br><b>${escapeHtml(person.name)}</b>`)),
    teamLine && para(span(`${teamLine}<br>&nbsp;&nbsp;`)),
    contact && para(contact),
    company.notice.trim() && `${blank}${noticeHtml(company.notice)}`,
  ]
    .filter(Boolean)
    .join('');
}

/** The codes of a mail as a table: no, code, description, maker / model, quantity, needed by, requisitions. */
export function itemsTable(rows: readonly string[][], header: readonly string[]): string {
  const noWrap = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) || /^\d+$/.test(v.trim()) || /^[A-Z]{2}-[A-Z0-9-]+$/i.test(v.trim());
  const cell = (tag: 'th' | 'td', v: string, wrap = true) =>
    `<${tag} style="border: 1px solid rgb(200, 200, 200); padding: 2px 6px;${wrap ? '' : ' white-space: nowrap;'} ${MAIL_FONT}">${escapeHtml(v).replace(/\n/g, '<br>')}</${tag}>`;
  return `<table style="border-collapse: collapse;"><thead><tr>${header.map((h) => cell('th', h, h.length > 10)).join('')}</tr></thead><tbody>${rows
    .map((r) => `<tr>${r.map((v) => cell('td', v, !noWrap(v))).join('')}</tr>`)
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
  return DOMPurify.sanitize(`<div style="${MAIL_FONT}">${styleBody(bodyHtml)}${signature}</div>`, { USE_PROFILES: { html: true } });
}

/** Editor paragraphs in the mail look: no gaps, 2.25pt in, Segoe UI; an empty one keeps its line. */
export function styleBody(html: string): string {
  return html
    .replace(/<p>\s*<\/p>/g, '<p>&nbsp;</p>')
    .replace(/<p>([\s\S]*?)<\/p>/g, (_, inner: string) => para(span(inner)))
    .replace(/<(ul|ol)>/g, `<$1 style="margin: 0 0 0 2.25pt; ${MAIL_FONT}">`)
    .replace(/<table style="/g, '<table style="margin-left: 2.25pt; ');
}

/** The plain text of a mail (sent with the HTML, for mail programs that show text only). */
export function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|tr|li)>/gi, '\n'), 'text/html');
  return (doc.body.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim();
}
