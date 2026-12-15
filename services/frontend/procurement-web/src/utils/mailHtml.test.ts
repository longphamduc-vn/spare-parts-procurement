import { describe, expect, it } from 'vitest';
import { fillHtml, htmlToText, itemsTable, mailDocument, signatureHtml, styleBody, textToHtml } from './mailHtml';

const person = { name: 'Pat Lee', team: 'Team 2', phone: '0123', email: 'pat@example.corp' };
const company = { company: 'Example Co', address: 'Lot 1, Park', notice: 'Private.\n\nOnly for you.' };

describe('mailHtml', () => {
  it('turns an old plain body into paragraphs and keeps an HTML body', () => {
    expect(textToHtml('Hi <x>\n\nBye')).toBe('<p>Hi &lt;x&gt;</p><p><br></p><p>Bye</p>');
    expect(textToHtml('<p>Hi</p>')).toBe('<p>Hi</p>');
  });

  it('fills placeholders escaped, puts the table outside a paragraph and keeps unknown names', () => {
    const table = itemsTable([['1', 'Q<1>']], ['No', 'Code']);
    const html = fillHtml('<p>Dear {contact}, {other}</p><p>{items}</p><p>{qty}</p>', { contact: 'A & B', qty: undefined }, table);
    expect(html).toBe(`<p>Dear A &amp; B, {other}</p>${table}<p>—</p>`);
    expect(table).toContain('Q&lt;1&gt;');
  });

  it('builds the signature in the company mail format', () => {
    const sig = signatureHtml(person, company);
    expect(sig).toContain('<br><b>Pat Lee</b>');
    expect(sig).toContain('Team 2 |&nbsp;Example Co<br>&nbsp;&nbsp;');
    expect(sig).toContain(`<span style="font-family: 'Segoe UI Symbol', sans-serif; font-size: 10pt;">📱</span><span style="font-family: 'Segoe UI', sans-serif; font-size: 10pt;">&nbsp;0123</span>`);
    expect(sig).toContain('✉</span>');
    expect(sig).toContain('&nbsp;<b><i>Warning</i></b><br>');
    expect(sig).toMatch(/font-size: 10pt;">Private\.<\/span><\/sub><\/i>/);
    expect(sig).toMatch(/font-size: 9pt;">Only for you\.<\/span><\/sub><\/i>/);
    const bare = signatureHtml({ ...person, phone: '' }, { company: '', address: '', notice: '' });
    expect(bare).not.toContain('📱');
    expect(bare).not.toContain('Warning');
  });

  it('gives editor paragraphs the mail look and keeps empty ones as a blank line', () => {
    expect(styleBody('<p>Hi</p><p></p><ul><li>x</li></ul>')).toBe(
      `<p style="margin: 0 0 0 2.25pt; line-height: 1.2;"><span style="font-family: 'Segoe UI', sans-serif; font-size: 10pt;">Hi</span></p>` +
        `<p style="margin: 0 0 0 2.25pt; line-height: 1.2;"><span style="font-family: 'Segoe UI', sans-serif; font-size: 10pt;">&nbsp;</span></p>` +
        `<ul style="margin: 0 0 0 2.25pt; font-family: 'Segoe UI', sans-serif; font-size: 10pt;"><li>x</li></ul>`,
    );
  });

  it('drops scripts and handlers from the whole mail and reads its text', () => {
    const html = mailDocument('<p onclick="x()">Hi<script>alert(1)</script></p>', '<p><b>Pat</b></p>');
    expect(html).not.toMatch(/script|onclick/);
    expect(htmlToText(html)).toBe('Hi\nPat');
  });
});
